import { Redirect, Stack, router, useFocusEffect } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { FlatList, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { MangaCard } from '../components/MangaCard';
import Ionicons from '@expo/vector-icons/Ionicons';
import { PictureSheet } from '../components/PictureSheet';
import { ProfileAvatar } from '../components/ProfileAvatar';
import { Loading } from '../components/ui';
import { useAuth } from '../store/auth';
import { useLibraryList, useSettings, useStableCallback, type LibraryEntry } from '../store/library';
import { useProfiles } from '../store/profiles';
import { useScheme } from '../store/appearance';
import { colors, radius, spacing, statusColors, statusLabelFor, themedStyles } from '../theme';
import { nicknameFor } from '../utils/auth';

export default function ProfileScreen() {
  useScheme();
  const auth = useAuth();
  const profiles = useProfiles();
  const [pictureOpen, setPictureOpen] = useState(false);

  // Pick up a confirmed email change whenever the screen is shown. The callback must keep one identity,
  // otherwise refreshing the user would re-trigger this effect in a loop.
  const refresh = useStableCallback(() => auth.refreshUser());
  useFocusEffect(
    useCallback(() => {
      refresh();
    }, [refresh]),
  );

  if (auth.status === 'loading') return <Loading label="Loading your profile…" />;
  if (auth.status !== 'signedIn' || !auth.user) return <Redirect href="/(tabs)/settings" />;

  const name = nicknameFor(auth.user);

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      {/* The settings icon (top right) opens the nickname, email and password changes. */}
      <Stack.Screen
        options={{
          headerRight: () => (
            <Pressable onPress={() => router.push('/account-settings')} hitSlop={12} accessibilityLabel="Account settings">
              <Ionicons name="settings-outline" size={22} color={colors.text} />
            </Pressable>
          ),
        }}
      />
      <ScrollView
        contentContainerStyle={{ padding: spacing.lg, paddingBottom: 56 }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
      >
        <View style={styles.header}>
          <Pressable onPress={() => setPictureOpen(true)} hitSlop={8} accessibilityLabel="Change the profile picture">
            <ProfileAvatar profile={profiles.active} size={84} />
            <View style={styles.cameraBadge}>
              <Ionicons name="camera" size={14} color="#fff" />
            </View>
          </Pressable>
          <Text style={styles.changePicture}>Change picture</Text>
          <Text style={styles.name}>{name}</Text>
          <Text style={styles.email}>{auth.user.email}</Text>
        </View>

        <LibraryOverview profileName={profiles.active.name} />

      </ScrollView>
      <PictureSheet visible={pictureOpen} profile={profiles.active} onClose={() => setPictureOpen(false)} />
    </KeyboardAvoidingView>
  );
}

// ---------------------------------------------------------------------------
// Library overview
// ---------------------------------------------------------------------------

const CARD_WIDTH = 104;

function LibraryOverview({ profileName }: { profileName: string }) {
  useScheme();
  const all = useLibraryList('all');
  const reading = useLibraryList('reading');
  const done = useLibraryList('completed');
  const later = useLibraryList('later');
  const dropped = useLibraryList('dropped');
  const favourites = useLibraryList('favorite');
  const [settings] = useSettings();
  const kind = settings.contentKind;
  const anime = kind === 'anime';

  const chaptersRead = all.reduce((total, e) => total + e.readChapters.length, 0);
  const rows: { key: string; title: string; color: string; items: LibraryEntry[] }[] = [
    { key: 'reading', title: statusLabelFor('reading', kind), color: statusColors.reading, items: reading },
    { key: 'completed', title: statusLabelFor('completed', kind), color: statusColors.completed, items: done },
    { key: 'later', title: statusLabelFor('later', kind), color: statusColors.later, items: later },
    { key: 'dropped', title: statusLabelFor('dropped', kind), color: statusColors.dropped, items: dropped },
    { key: 'favorite', title: 'Favourites', color: colors.favorite, items: favourites },
  ].filter((r) => r.items.length > 0);

  return (
    <View style={{ marginTop: spacing.xl }}>
      <Text style={styles.sectionTitle}>{`Library of ${profileName}`}</Text>
      <View style={styles.stats}>
        <Stat value={all.length} label="Titles" />
        <Stat value={done.length} label={statusLabelFor('completed', kind)} />
        <Stat value={chaptersRead} label={anime ? 'Episodes watched' : 'Chapters read'} />
      </View>

      {rows.length === 0 ? (
        <Text style={styles.hint}>
          {anime
            ? 'Anime you favourite or start watching will show up here, grouped by Watching, Completed, Planned and Dropped.'
            : 'Titles you favourite or start reading will show up here, grouped by Reading, Done and For later.'}
        </Text>
      ) : (
        rows.map((row) => (
          <View key={row.key} style={{ marginTop: spacing.lg }}>
            <View style={styles.rowHeader}>
              <View style={[styles.dot, { backgroundColor: row.color }]} />
              <Text style={styles.rowTitle}>{row.title}</Text>
              <Text style={styles.rowCount}>{row.items.length}</Text>
            </View>
            <FlatList
              horizontal
              data={row.items}
              keyExtractor={(e) => e.id}
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: spacing.md }}
              renderItem={({ item }) => <MangaCard manga={item} width={CARD_WIDTH} />}
            />
          </View>
        ))
      )}
    </View>
  );
}

function Stat({ value, label }: { value: number; label: string }) {
  useScheme();
  return (
    <View style={styles.stat}>
      <Text style={styles.statValue}>{value.toLocaleString()}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  header: { alignItems: 'center', marginTop: spacing.md },
  cameraBadge: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: colors.accentStrong,
    borderWidth: 2,
    borderColor: colors.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  changePicture: { color: colors.accent, fontSize: 13, fontWeight: '700', marginTop: spacing.sm },
  name: { color: colors.text, fontSize: 22, fontWeight: '800', marginTop: spacing.sm },
  email: { color: colors.textMuted, fontSize: 14, marginTop: 2 },
  sectionTitle: {
    color: colors.textMuted,
    fontSize: 13,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    marginBottom: spacing.sm,
    marginLeft: 4,
  },
  hint: { color: colors.textMuted, fontSize: 13, lineHeight: 18 },
  stats: { flexDirection: 'row', gap: spacing.md },
  stat: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: spacing.md,
    alignItems: 'center',
  },
  statValue: { color: colors.text, fontSize: 22, fontWeight: '800' },
  statLabel: { color: colors.textMuted, fontSize: 12, marginTop: 2 },
  rowHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.sm },
  dot: { width: 8, height: 8, borderRadius: 4 },
  rowTitle: { color: colors.text, fontSize: 16, fontWeight: '700' },
  rowCount: { color: colors.textMuted, fontSize: 13 },
}));
