import Ionicons from '@expo/vector-icons/Ionicons';
import * as ImagePicker from 'expo-image-picker';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Linking, Modal, Pressable, StyleSheet, Text, View } from 'react-native';

import { useScheme } from '../store/appearance';
import { useAuth } from '../store/auth';
import { readConsent } from '../store/photoConsent';
import { useProfiles } from '../store/profiles';
import { colors, radius, spacing, themedStyles } from '../theme';
import { accessLabel, accessState, profileAccessState, type AccessKind } from '../utils/permissions';
import { pickProfilePhoto, type PhotoSource } from '../utils/pickPhoto';
import { spaceKey, type Avatar, type Profile } from '../utils/profiles';
import { AvatarPicker } from './AvatarPicker';
import { ProfileAvatar } from './ProfileAvatar';

/**
 * Change the picture of a profile: take a photo, choose one from the gallery, choose an icon, or remove the photo.
 * It is opened from the Account screen, for the profile that is open.
 */
export function PictureSheet({ visible, profile, onClose }: { visible: boolean; profile: Profile; onClose: () => void }) {
  useScheme();
  const profiles = useProfiles();
  const auth = useAuth();
  const profileKey = spaceKey(auth.user?.uid ?? '', profile.id);
  const [busy, setBusy] = useState<PhotoSource | 'remove' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [iconOpen, setIconOpen] = useState(false);
  // What the phone allows right now (shown below the options, refreshed after each use).
  const [cameraPermission, , refreshCamera] = ImagePicker.useCameraPermissions();
  const [photosPermission, , refreshPhotos] = ImagePicker.useMediaLibraryPermissions();
  // Every profile agrees for itself: this profile's own answers, on top of what the phone allows.
  const [agreed, setAgreed] = useState({ camera: false, photos: false });
  const loadAgreed = useCallback(() => {
    void readConsent(profileKey).then(setAgreed);
  }, [profileKey]);
  useEffect(() => {
    loadAgreed();
  }, [loadAgreed, visible]);
  const camera = profileAccessState(accessState(cameraPermission), agreed.camera);
  const photos = profileAccessState(accessState(photosPermission), agreed.photos);

  const close = () => {
    setError(null);
    onClose();
  };

  const choose = async (source: PhotoSource) => {
    if (busy) return;
    setBusy(source);
    setError(null);
    try {
      const photo = await pickProfilePhoto(source, { key: profileKey, name: profile.name });
      if (photo) {
        await profiles.setPhoto(profile.id, photo);
        close();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(null);
      void refreshCamera();
      void refreshPhotos();
      loadAgreed();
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

            <View style={styles.access}>
              <Text style={styles.accessTitle}>What ShadowMoon may use on this phone</Text>
              <AccessRow kind="camera" state={camera} />
              <AccessRow kind="photos" state={photos} />
              <Text style={styles.accessHint}>Every profile is asked for itself the first time it uses the camera or your photos, even if another profile already allowed it.</Text>
            </View>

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

function AccessRow({ kind, state }: { kind: AccessKind; state: ReturnType<typeof accessState> }) {
  useScheme();
  if (!state) return null; // still being read from the phone
  const good = state === 'allowed' || state === 'limited';
  return (
    <View style={styles.accessRow}>
      <Ionicons
        name={good ? 'checkmark-circle' : state === 'blocked' ? 'close-circle' : 'help-circle-outline'}
        size={16}
        color={good ? colors.success : state === 'blocked' ? colors.danger : colors.textMuted}
      />
      <Text style={styles.accessText}>{accessLabel(kind, state)}</Text>
      {state === 'blocked' || state === 'limited' ? (
        <Pressable onPress={() => void Linking.openSettings()} hitSlop={8}>
          <Text style={styles.accessLink}>Settings</Text>
        </Pressable>
      ) : null}
    </View>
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
  access: { marginTop: spacing.md, padding: spacing.md, borderRadius: radius.md, backgroundColor: colors.surfaceAlt, gap: spacing.sm },
  accessTitle: { color: colors.text, fontSize: 13, fontWeight: '700' },
  accessRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  accessText: { flex: 1, color: colors.textMuted, fontSize: 13 },
  accessLink: { color: colors.accent, fontSize: 13, fontWeight: '700' },
  accessHint: { color: colors.textDim, fontSize: 12, lineHeight: 16 },
  cancel: { alignSelf: 'center', paddingTop: spacing.md },
  cancelText: { color: colors.textMuted, fontSize: 14, fontWeight: '600' },
}));
