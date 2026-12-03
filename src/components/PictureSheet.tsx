import Ionicons from '@expo/vector-icons/Ionicons';
import React, { useState } from 'react';
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, View } from 'react-native';

import { useScheme } from '../store/appearance';
import { useProfiles } from '../store/profiles';
import { colors, radius, spacing, themedStyles } from '../theme';
import { pickProfilePhoto, type PhotoSource } from '../utils/pickPhoto';
import type { Avatar, Profile } from '../utils/profiles';
import { AvatarPicker } from './AvatarPicker';
import { ProfileAvatar } from './ProfileAvatar';

/**
 * Change the picture of a profile: take a photo, choose one from the gallery, choose an icon, or remove the photo.
 * It is opened from the Account screen, for the profile that is open.
 */
export function PictureSheet({ visible, profile, onClose }: { visible: boolean; profile: Profile; onClose: () => void }) {
  useScheme();
  const profiles = useProfiles();
  const [busy, setBusy] = useState<PhotoSource | 'remove' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [iconOpen, setIconOpen] = useState(false);

  const close = () => {
    setError(null);
    onClose();
  };

  const choose = async (source: PhotoSource) => {
    if (busy) return;
    setBusy(source);
    setError(null);
    try {
      const photo = await pickProfilePhoto(source);
      if (photo) {
        await profiles.setPhoto(profile.id, photo);
        close();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(null);
    }
  };

  const removePhoto = async () => {
    if (busy) return;
    setBusy('remove');
    setError(null);
    try {
      await profiles.setPhoto(profile.id, null);
      close();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(null);
    }
  };

  const saveIcon = async (avatar: Avatar | null) => {
    await profiles.setAvatar(profile.id, avatar);
    close();
  };

  return (
    <>
      <Modal visible={visible && !iconOpen} transparent animationType="fade" onRequestClose={close} statusBarTranslucent>
        <Pressable style={styles.backdrop} onPress={close}>
          {/* The sheet itself must not close when it is tapped. */}
          <Pressable style={styles.sheet} onPress={() => {}}>
            <Text style={styles.title}>Profile picture</Text>
            <Text style={styles.hint}>For the profile “{profile.name}”.</Text>
            <View style={styles.preview}>
              <ProfileAvatar profile={profile} size={84} />
            </View>

            <Option icon="camera-outline" label="Take a photo" busy={busy === 'camera'} disabled={!!busy} onPress={() => choose('camera')} />
            <Option icon="images-outline" label="Choose from gallery" busy={busy === 'library'} disabled={!!busy} onPress={() => choose('library')} />
            <Option icon="happy-outline" label="Choose an icon" disabled={!!busy} onPress={() => setIconOpen(true)} />
            {profile.photo ? (
              <Option icon="trash-outline" label="Remove photo" danger busy={busy === 'remove'} disabled={!!busy} onPress={removePhoto} />
            ) : null}

            {error ? <Text style={styles.error}>{error}</Text> : null}

            <Pressable onPress={close} hitSlop={8} style={styles.cancel}>
              <Text style={styles.cancelText}>Cancel</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>

      {iconOpen && (
        <AvatarPicker
          visible
          profile={profile}
          onSave={saveIcon}
          onClose={() => setIconOpen(false)} // cancelling goes back to the sheet; saving also closes the sheet (see saveIcon)
        />
      )}
    </>
  );
}

function Option({ icon, label, onPress, busy, disabled, danger }: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
  onPress: () => void;
  busy?: boolean;
  disabled?: boolean;
  danger?: boolean;
}) {
  useScheme();
  return (
    <Pressable onPress={onPress} disabled={disabled} style={({ pressed }) => [styles.option, pressed && { opacity: 0.7 }, disabled && !busy && { opacity: 0.5 }]}>
      {busy ? <ActivityIndicator color={colors.accent} /> : <Ionicons name={icon} size={22} color={danger ? colors.danger : colors.accent} />}
      <Text style={[styles.optionText, danger && { color: colors.danger }]}>{label}</Text>
    </Pressable>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    padding: spacing.lg,
    paddingBottom: spacing.xl,
    gap: spacing.xs,
  },
  title: { color: colors.text, fontSize: 18, fontWeight: '800', textAlign: 'center' },
  hint: { color: colors.textMuted, fontSize: 13, textAlign: 'center' },
  preview: { alignItems: 'center', marginVertical: spacing.md },
  option: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.md, borderTopWidth: 1, borderTopColor: colors.border },
  optionText: { color: colors.text, fontSize: 16, fontWeight: '600' },
  error: { color: colors.danger, fontSize: 13, lineHeight: 18, textAlign: 'center', marginTop: spacing.sm },
  cancel: { alignSelf: 'center', paddingTop: spacing.md },
  cancelText: { color: colors.textMuted, fontSize: 14, fontWeight: '600' },
}));
