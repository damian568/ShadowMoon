import Ionicons from '@expo/vector-icons/Ionicons';
import { Redirect, Stack, router } from 'expo-router';
import React, { useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { ProfileAvatar } from '../components/ProfileAvatar';
import { Button, Loading } from '../components/ui';
import { useScheme } from '../store/appearance';
import { useAuth } from '../store/auth';
import { useProfiles } from '../store/profiles';
import { useSwitchProfile } from '../sync/useSwitchProfile';
import { colors, radius, spacing, themedStyles } from '../theme';
import { MAIN_PROFILE_ID, MAX_PROFILES, PROFILE_NAME_MAX, validateProfileName, type Profile } from '../utils/profiles';

const messageOf = (e: unknown) => (e instanceof Error && e.message ? e.message : 'Something went wrong. Please try again.');

/**
 * Pick the profile to read as, and add profiles. One account holds up to 10, each with its own library and settings.
 * The icon at the top right turns on edit mode, where a profile can be renamed or deleted; tapping it again (now a
 * tick) turns it off.
 */
export default function ProfilesScreen() {
  useScheme();
  const auth = useAuth();
  const profiles = useProfiles();
  const switchProfile = useSwitchProfile();

  const [switching, setSwitching] = useState<string | null>(null);
  const [managing, setManaging] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [newName, setNewName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (auth.status === 'loading') return <Loading label="Loading your profiles…" />;
  if (auth.status !== 'signedIn' || !auth.user) return <Redirect href="/(tabs)/settings" />;
  if (!profiles.ready) return <Loading label="Loading your profiles…" />;

  const open = async (p: Profile) => {
    if (managing || busy || switching || p.id === profiles.activeId) return;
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
      await profiles.add(newName);
      setNewName('');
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

  const toggleManage = () => {
    setManaging((on) => !on);
    setEditingId(null);
    setError(null);
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Stack.Screen
        options={{
          headerRight: () => (
            <Pressable
              onPress={toggleManage}
              disabled={busy || !!switching}
              hitSlop={12}
              accessibilityLabel={managing ? 'Done managing profiles' : 'Manage profiles'}
            >
              <Ionicons name={managing ? 'checkmark-circle' : 'create-outline'} size={24} color={managing ? colors.accent : colors.text} />
            </Pressable>
          ),
        }}
      />
      <ScrollView contentContainerStyle={{ padding: spacing.lg, paddingBottom: 56 }} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
        <Text style={styles.title}>{managing ? 'Manage profiles' : 'Who is reading?'}</Text>
        <Text style={styles.subtitle}>
          {managing
            ? 'Tap the pencil to rename a profile, or the bin to delete it. The first profile and the one that is open cannot be deleted. Tap the tick at the top right when you are done.'
            : `One account can hold up to ${MAX_PROFILES} profiles. Every profile has its own library, reading progress, settings and Dark/Light choice.`}
        </Text>

        <View style={styles.list}>
          {profiles.profiles.map((p, i) => {
            const current = p.id === profiles.activeId;
            const editing = managing && editingId === p.id;
            return (
              <View key={p.id} style={[styles.row, i > 0 && styles.rowBorder]}>
                <ProfileAvatar profile={p} ring={current} />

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
                ) : managing ? (
                  <>
                    <View style={styles.rowMain}>
                      <Text style={styles.name} numberOfLines={1}>{p.name}</Text>
                      {current ? (
                        <View style={styles.badge}>
                          <Ionicons name="checkmark" size={12} color={colors.success} />
                          <Text style={styles.badgeText}>Open now</Text>
                        </View>
                      ) : null}
                    </View>
                    <Pressable
                      onPress={() => { setEditingId(p.id); setDraft(p.name); setError(null); }}
                      disabled={busy}
                      hitSlop={8}
                      style={styles.iconBtn}
                      accessibilityLabel={`Rename ${p.name}`}
                    >
                      <Ionicons name="pencil-outline" size={20} color={colors.textMuted} />
                    </Pressable>
                    {p.id !== MAIN_PROFILE_ID && !current && (
                      <Pressable onPress={() => confirmDelete(p)} disabled={busy} hitSlop={8} style={styles.iconBtn} accessibilityLabel={`Delete ${p.name}`}>
                        <Ionicons name="trash-outline" size={20} color={colors.danger} />
                      </Pressable>
                    )}
                  </>
                ) : (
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
                )}
              </View>
            );
          })}
        </View>

        {!managing && <Text style={styles.hint}>To change the picture of a profile, open that profile and go to Settings → Account.</Text>}

        <Text style={styles.sectionTitle}>{`Add a profile (${profiles.profiles.length} of ${MAX_PROFILES})`}</Text>
        {profiles.canAdd ? (
          <>
            <View style={styles.addRow}>
              <TextInput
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
          <Text style={styles.hint}>
            {managing ? `This account has all ${MAX_PROFILES} profiles. Delete one to make room for another.` : `This account has all ${MAX_PROFILES} profiles.`}
          </Text>
        )}

        {error ? <Text style={styles.error}>{error}</Text> : null}
      </ScrollView>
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
