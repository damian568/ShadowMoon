import Ionicons from '@expo/vector-icons/Ionicons';
import { Redirect, router } from 'expo-router';
import React, { useRef, useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { AvatarPicker } from '../components/AvatarPicker';
import { ProfileAvatar } from '../components/ProfileAvatar';
import { Button, Loading } from '../components/ui';
import { useScheme } from '../store/appearance';
import { useAuth } from '../store/auth';
import { useProfiles } from '../store/profiles';
import { useSwitchProfile } from '../sync/useSwitchProfile';
import { colors, radius, spacing, themedStyles } from '../theme';
import { MAIN_PROFILE_ID, MAX_PROFILES, PROFILE_NAME_MAX, validateProfileName, type Avatar, type Profile } from '../utils/profiles';

const messageOf = (e: unknown) => (e instanceof Error && e.message ? e.message : 'Something went wrong. Please try again.');

/** Pick the profile to read as, and add, rename or delete profiles. One account holds up to 10, each with its own library and settings. */
export default function ProfilesScreen() {
  useScheme();
  const auth = useAuth();
  const profiles = useProfiles();
  const switchProfile = useSwitchProfile();

  const [switching, setSwitching] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [newName, setNewName] = useState('');
  const [newAvatar, setNewAvatar] = useState<Avatar | null>(null);
  /** Whose picture is being chosen: an existing profile's id, 'new' for the profile being added, or nobody. */
  const [pickerFor, setPickerFor] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const addRef = useRef<React.ComponentRef<typeof TextInput>>(null);

  if (auth.status === 'loading') return <Loading label="Loading your profiles…" />;
  if (auth.status !== 'signedIn' || !auth.user) return <Redirect href="/(tabs)/settings" />;
  if (!profiles.ready) return <Loading label="Loading your profiles…" />;

  const open = async (p: Profile) => {
    if (busy || switching || p.id === profiles.activeId) return;
    setError(null);
    setSwitching(p.id);
    const done = await switchProfile(p.id);
    setSwitching(null);
    if (done) {
      if (router.canGoBack()) router.back();
      else router.replace('/');
    }
  };

  const add = async () => {
    if (busy) return;
    const problem = validateProfileName(newName, profiles.profiles);
    if (problem) return setError(problem);
    setBusy(true);
    setError(null);
    try {
      await profiles.add(newName, newAvatar);
      setNewName('');
      setNewAvatar(null);
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  };

  const saveRename = async (p: Profile) => {
    if (busy) return;
    const problem = validateProfileName(draft, profiles.profiles, p.id);
    if (problem) return setError(problem);
    setBusy(true);
    setError(null);
    try {
      await profiles.rename(p.id, draft);
      setEditingId(null);
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  };

  const confirmDelete = (p: Profile) => {
    Alert.alert(
      `Delete ${p.name}?`,
      'Its library, reading progress and settings are deleted from your account. This cannot be undone. Your other profiles are not touched.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            setBusy(true);
            setError(null);
            try {
              await profiles.remove(p.id);
            } catch (e) {
              setError(messageOf(e));
            } finally {
              setBusy(false);
            }
          },
        },
      ],
    );
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={{ padding: spacing.lg, paddingBottom: 56 }} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
        <Text style={styles.title}>Who is reading?</Text>
        <Text style={styles.subtitle}>
          One account can hold up to {MAX_PROFILES} profiles. Every profile has its own library, reading progress, settings and Dark/Light choice.
        </Text>

        <View style={styles.list}>
          {profiles.profiles.map((p, i) => {
            const current = p.id === profiles.activeId;
            const editing = editingId === p.id;
            return (
              <View key={p.id} style={[styles.row, i > 0 && styles.rowBorder]}>
                <Pressable
                  onPress={() => setPickerFor(p.id)}
                  disabled={busy || !!switching}
                  hitSlop={6}
                  accessibilityLabel={`Change the picture of ${p.name}`}
                >
                  <ProfileAvatar profile={p} ring={current} />
                  <View style={styles.editBadge}>
                    <Ionicons name="color-palette" size={11} color="#fff" />
                  </View>
                </Pressable>

                {editing ? (
                  <View style={{ flex: 1, gap: spacing.sm }}>
                    <TextInput
                      value={draft}
                      onChangeText={setDraft}
                      autoFocus
                      maxLength={PROFILE_NAME_MAX + 5}
                      placeholder="Profile name"
                      placeholderTextColor={colors.textDim}
                      style={styles.input}
                      returnKeyType="done"
                      onSubmitEditing={() => saveRename(p)}
                      editable={!busy}
                    />
                    <View style={styles.editActions}>
                      <Pressable onPress={() => saveRename(p)} disabled={busy} hitSlop={8}>
                        <Text style={styles.save}>Save</Text>
                      </Pressable>
                      <Pressable onPress={() => { setEditingId(null); setError(null); }} hitSlop={8}>
                        <Text style={styles.cancel}>Cancel</Text>
                      </Pressable>
                    </View>
                  </View>
                ) : (
                  <>
                    <Pressable
                      onPress={() => open(p)}
                      disabled={current || !!switching || busy}
                      style={({ pressed }) => [styles.rowMain, pressed && { opacity: 0.7 }]}
                      accessibilityLabel={current ? `${p.name}, open now` : `Switch to ${p.name}`}
                    >
                      <Text style={styles.name} numberOfLines={1}>{p.name}</Text>
                      {current ? (
                        <View style={styles.badge}>
                          <Ionicons name="checkmark" size={12} color={colors.success} />
                          <Text style={styles.badgeText}>Open now</Text>
                        </View>
                      ) : switching === p.id ? (
                        <ActivityIndicator color={colors.accent} />
                      ) : (
                        <Text style={styles.switchText}>Switch</Text>
                      )}
                    </Pressable>
                    <Pressable
                      onPress={() => { setEditingId(p.id); setDraft(p.name); setError(null); }}
                      disabled={busy || !!switching}
                      hitSlop={8}
                      style={styles.iconBtn}
                      accessibilityLabel={`Rename ${p.name}`}
                    >
                      <Ionicons name="pencil-outline" size={18} color={colors.textMuted} />
                    </Pressable>
                    {p.id !== MAIN_PROFILE_ID && !current && (
                      <Pressable
                        onPress={() => confirmDelete(p)}
                        disabled={busy || !!switching}
                        hitSlop={8}
                        style={styles.iconBtn}
                        accessibilityLabel={`Delete ${p.name}`}
                      >
                        <Ionicons name="trash-outline" size={18} color={colors.danger} />
                      </Pressable>
                    )}
                  </>
                )}
              </View>
            );
          })}
        </View>

        <Text style={styles.sectionTitle}>{`Add a profile (${profiles.profiles.length} of ${MAX_PROFILES})`}</Text>
        {profiles.canAdd ? (
          <>
            <View style={styles.addRow}>
              <Pressable onPress={() => setPickerFor('new')} disabled={busy} hitSlop={6} accessibilityLabel="Choose a picture for the new profile">
                <ProfileAvatar profile={{ id: 'new', name: newName.trim() || '?', avatar: newAvatar ?? undefined }} />
                <View style={styles.editBadge}>
                  <Ionicons name="color-palette" size={11} color="#fff" />
                </View>
              </Pressable>
              <TextInput
                ref={addRef}
                value={newName}
                onChangeText={(v) => { setNewName(v); if (error) setError(null); }}
                placeholder="Name of the new profile"
                placeholderTextColor={colors.textDim}
                maxLength={PROFILE_NAME_MAX + 5}
                style={[styles.input, { flex: 1 }]}
                returnKeyType="done"
                onSubmitEditing={add}
                editable={!busy}
              />
            </View>
            <Button label="Add profile" icon="person-add-outline" onPress={add} loading={busy} disabled={newName.trim().length === 0} style={{ marginTop: spacing.md }} />
          </>
        ) : (
          <Text style={styles.hint}>This account has all {MAX_PROFILES} profiles. Delete one to make room for another.</Text>
        )}

        {error ? <Text style={styles.error}>{error}</Text> : null}
      </ScrollView>

      {pickerFor !== null && (
        <AvatarPicker
          // A fresh picker for each profile, so it starts from that profile's current picture.
          key={pickerFor}
          visible
          profile={
            pickerFor === 'new'
              ? { id: 'new', name: newName.trim() || '?', avatar: newAvatar ?? undefined }
              : (profiles.profiles.find((p) => p.id === pickerFor) ?? { id: pickerFor, name: '?' })
          }
          onSave={(avatar) => (pickerFor === 'new' ? setNewAvatar(avatar) : profiles.setAvatar(pickerFor, avatar))}
          onClose={() => setPickerFor(null)}
        />
      )}
    </KeyboardAvoidingView>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  title: { color: colors.text, fontSize: 24, fontWeight: '800' },
  subtitle: { color: colors.textMuted, fontSize: 14, lineHeight: 20, marginTop: spacing.sm },
  list: {
    marginTop: spacing.lg,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.md },
  rowBorder: { borderTopWidth: 1, borderTopColor: colors.border },
  rowMain: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, paddingVertical: spacing.xs },
  editBadge: {
    position: 'absolute',
    right: -3,
    bottom: -3,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: colors.accentStrong,
    borderWidth: 2,
    borderColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginTop: spacing.sm },
  name: { flex: 1, color: colors.text, fontSize: 16, fontWeight: '700' },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  badgeText: { color: colors.success, fontSize: 12, fontWeight: '700' },
  switchText: { color: colors.accent, fontSize: 13, fontWeight: '700' },
  iconBtn: { paddingHorizontal: spacing.xs, paddingVertical: spacing.sm },
  editActions: { flexDirection: 'row', gap: spacing.lg },
  save: { color: colors.accent, fontSize: 14, fontWeight: '700' },
  cancel: { color: colors.textMuted, fontSize: 14, fontWeight: '600' },
  input: {
    color: colors.text,
    fontSize: 16,
    backgroundColor: colors.surfaceAlt,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    height: 46,
  },
  sectionTitle: { color: colors.textMuted, fontSize: 13, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.8, marginTop: spacing.xl, marginLeft: 4 },
  hint: { color: colors.textMuted, fontSize: 13, lineHeight: 18, marginTop: spacing.sm },
  error: { color: colors.danger, fontSize: 13, lineHeight: 18, marginTop: spacing.lg, textAlign: 'center' },
}));
