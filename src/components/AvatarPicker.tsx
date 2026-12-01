import Ionicons from '@expo/vector-icons/Ionicons';
import React, { useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useScheme } from '../store/appearance';
import { colors, radius, spacing, themedStyles } from '../theme';
import { AVATAR_COLORS, AVATAR_ICONS, avatarColor, type Avatar, type Profile } from '../utils/profiles';
import { ProfileAvatar } from './ProfileAvatar';

/** Opens with the profile's current avatar. Use `key` to start fresh each time it is opened for another profile. */
export function AvatarPicker({ visible, profile, onSave, onClose }: {
  visible: boolean;
  /** Who it is for (for the preview and the starting choice). */
  profile: Pick<Profile, 'id' | 'name' | 'avatar'>;
  /** Called with the chosen avatar, or null for "use the first letter". Rejects to show an error. */
  onSave: (avatar: Avatar | null) => Promise<void> | void;
  onClose: () => void;
}) {
  useScheme();
  const [icon, setIcon] = useState<Avatar['icon'] | null>(profile.avatar?.icon ?? null);
  const [color, setColor] = useState<Avatar['color']>(profile.avatar?.color ?? (avatarColor(profile.id) as Avatar['color']));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async (avatar: Avatar | null) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await onSave(avatar);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const preview = { id: profile.id, name: profile.name, avatar: icon ? { icon, color } : undefined };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={styles.backdrop} onPress={onClose}>
        {/* The sheet itself must not close when it is tapped. */}
        <Pressable style={styles.sheet} onPress={() => {}}>
          <Text style={styles.title}>Choose a picture</Text>
          <View style={styles.previewWrap}>
            <ProfileAvatar profile={preview} size={72} />
          </View>

          <ScrollView style={{ maxHeight: 320 }} keyboardShouldPersistTaps="handled">
            <Text style={styles.label}>Icon</Text>
            <View style={styles.grid}>
              {AVATAR_ICONS.map((name) => {
                const selected = name === icon;
                return (
                  <Pressable
                    key={name}
                    onPress={() => setIcon(name)}
                    style={[styles.cell, selected && { backgroundColor: color, borderColor: color }]}
                    accessibilityLabel={`Icon ${name}`}
                    accessibilityState={{ selected }}
                  >
                    <Ionicons name={name} size={24} color={selected ? '#fff' : colors.textMuted} />
                  </Pressable>
                );
              })}
            </View>

            <Text style={styles.label}>Colour</Text>
            <View style={styles.colorRow}>
              {AVATAR_COLORS.map((c) => (
                <Pressable
                  key={c}
                  onPress={() => setColor(c)}
                  style={[styles.swatch, { backgroundColor: c }, c === color && styles.swatchOn]}
                  accessibilityLabel={`Colour ${c}`}
                  accessibilityState={{ selected: c === color }}
                >
                  {c === color && <Ionicons name="checkmark" size={16} color="#fff" />}
                </Pressable>
              ))}
            </View>
          </ScrollView>

          {error ? <Text style={styles.error}>{error}</Text> : null}

          <Pressable
            onPress={() => save(icon ? { icon, color } : null)}
            disabled={busy}
            style={[styles.primary, busy && { opacity: 0.6 }]}
          >
            {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryText}>{icon ? 'Use this picture' : 'Use my first letter'}</Text>}
          </Pressable>
          {profile.avatar && icon !== null ? (
            <Pressable onPress={() => { setIcon(null); }} disabled={busy} hitSlop={8} style={styles.linkWrap}>
              <Text style={styles.link}>Use my first letter instead</Text>
            </Pressable>
          ) : null}
          <Pressable onPress={onClose} hitSlop={8} style={styles.linkWrap}>
            <Text style={styles.cancel}>Cancel</Text>
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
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
    gap: spacing.sm,
  },
  title: { color: colors.text, fontSize: 18, fontWeight: '800', textAlign: 'center' },
  previewWrap: { alignItems: 'center', marginVertical: spacing.sm },
  label: { color: colors.textMuted, fontSize: 12, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.8, marginTop: spacing.sm, marginBottom: spacing.sm },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  cell: {
    width: 52,
    height: 52,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceAlt,
    borderWidth: 1,
    borderColor: colors.border,
  },
  colorRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, paddingBottom: spacing.sm },
  swatch: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  swatchOn: { borderWidth: 2, borderColor: colors.text },
  error: { color: colors.danger, fontSize: 13, textAlign: 'center' },
  primary: { height: 48, borderRadius: radius.md, backgroundColor: colors.accentStrong, alignItems: 'center', justifyContent: 'center', marginTop: spacing.sm },
  primaryText: { color: '#fff', fontSize: 15, fontWeight: '700' },
  linkWrap: { alignSelf: 'center', paddingTop: spacing.sm },
  link: { color: colors.accent, fontSize: 14, fontWeight: '600' },
  cancel: { color: colors.textMuted, fontSize: 14, fontWeight: '600' },
}));
