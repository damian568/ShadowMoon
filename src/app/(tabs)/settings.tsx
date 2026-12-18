import Ionicons from '@expo/vector-icons/Ionicons';
import Constants from 'expo-constants';
import { Image } from 'expo-image';
import * as WebBrowser from 'expo-web-browser';
import React from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';

import { router } from 'expo-router';

import { ProfileAvatar } from '../../components/ProfileAvatar';
import { Chip, SourceIcon } from '../../components/ui';
import { getProvider, visibleProviders, type ContentKind } from '../../providers';
import { useAuth } from '../../store/auth';
import { activeProviderId, NOVEL_FONT_SIZES, useLibrary, type ReaderMode } from '../../store/library';
import { useDiagnostics } from '../../store/diagnostics';
import { useProfiles } from '../../store/profiles';
import { useSync, type SyncApi } from '../../sync/SyncProvider';
import { useSignOut } from '../../sync/useSignOut';
import { nicknameFor } from '../../utils/auth';
import { MAX_PROFILES } from '../../utils/profiles';
import { timeAgo } from '../../utils/time';
import { useScheme } from '../../store/appearance';
import { colors, radius, spacing, themedStyles } from '../../theme';

const READER_MODES: { key: ReaderMode; label: string; hint: string }[] = [
  { key: 'auto', label: 'Auto', hint: 'Vertical scroll for manhwa/manhua, page-by-page (right-to-left) for manga.' },
  { key: 'vertical', label: 'Vertical scroll', hint: 'Always scroll pages top to bottom (webtoon style).' },
  { key: 'paged', label: 'Paged', hint: 'Always swipe page by page, right-to-left. Pinch to zoom.' },
];

const CONTENT_KINDS: { key: ContentKind; label: string; icon: React.ComponentProps<typeof Ionicons>['name']; hint: string }[] = [
  {
    key: 'manga',
    label: 'Manga & Manhwa',
    icon: 'images-outline',
    hint: 'Comics made of pictures: manga, manhwa and manhua.',
  },
  {
    key: 'novel',
    label: 'Light Novels',
    icon: 'book-outline',
    hint: 'Text only, no pictures, in a reader made for long reading.',
  },
  {
    key: 'anime',
    label: 'Anime',
    icon: 'tv-outline',
    hint: 'Track the episodes you watch, where you stopped and when new ones come out. Episodes open on the official streaming sites.',
  },
];

const UPDATE_INTERVALS = [
  { minutes: 15, label: '15 min' },
  { minutes: 30, label: '30 min' },
  { minutes: 60, label: '1 hour' },
  { minutes: 180, label: '3 hours' },
  { minutes: 0, label: 'Manual' },
];

export default function SettingsScreen() {
  useScheme();
  const { state, updateSettings, resetLibrary } = useLibrary();
  const auth = useAuth();
  const sync = useSync();
  const signOut = useSignOut();
  const profiles = useProfiles();
  const diagnostics = useDiagnostics();
  const s = state.settings;
  const novel = s.contentKind === 'novel';
  const anime = s.contentKind === 'anime';
  const sources = visibleProviders(s.showMature, s.contentKind);
  const activeProvider = getProvider(activeProviderId(s));

  // Turning 18+ titles on asks for confirmation first; turning them off needs none.
  const toggleMature = (on: boolean) => {
    if (!on) return updateSettings({ showMature: false });
    Alert.alert('Show 18+ titles?', 'These titles contain adult content. Only turn this on if you are 18 or older.', [
      { text: 'Cancel', style: 'cancel' },
      { text: "I'm 18 or older", onPress: () => updateSettings({ showMature: true }) },
    ]);
  };

  const confirmReset = () =>
    Alert.alert('Reset library?', 'This removes all favourites, lists and reading progress from this device.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Reset', style: 'destructive', onPress: resetLibrary },
    ]);

  const clearCache = async () => {
    await Image.clearDiskCache();
    await Image.clearMemoryCache();
    Alert.alert('Done', 'Image cache cleared.');
  };

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={{ padding: spacing.lg, paddingBottom: 48 }}>
      <Group title="Account">
        {auth.status === 'signedIn' ? (
          <>
            <Row
              icon="person-circle-outline"
              title={nicknameFor(auth.user)}
              subtitle={auth.user?.email ?? 'Signed in'}
              onPress={() => router.push('/profile')}
            />
            <Row
              icon={sync.status === 'error' ? 'cloud-offline-outline' : 'cloud-done-outline'}
              title="Library sync"
              subtitle={syncSubtitle(sync)}
              onPress={() => sync.syncNow()}
            />
            <Row
              icon="people-outline"
              leading={<ProfileAvatar profile={profiles.active} size={34} />}
              title={`Profile: ${profiles.active.name}`}
              subtitle={`Switch or add a profile (${profiles.profiles.length} of ${MAX_PROFILES}). Each has its own library and settings.`}
              onPress={() => router.push('/profiles')}
            />
            <Row icon="log-out-outline" title="Sign out" onPress={signOut} />
          </>
        ) : (
          <>
            <Row
              icon="log-in-outline"
              title="Sign in"
              subtitle="Get your favourites and reading progress on this phone."
              onPress={() => router.push('/auth/login')}
            />
            <Row icon="person-add-outline" title="Create an account" onPress={() => router.push('/auth/register')} />
          </>
        )}
      </Group>

      <Group title="I read / watch">
        <View style={styles.chipWrap}>
          {CONTENT_KINDS.map((k) => (
            <Chip key={k.key} label={k.label} icon={k.icon} active={s.contentKind === k.key} onPress={() => updateSettings({ contentKind: k.key })} />
          ))}
        </View>
        <Text style={styles.hint}>
          {CONTENT_KINDS.find((k) => k.key === s.contentKind)?.hint} Manga, light novels and anime each have their own library, sources and updates. Switching never deletes anything.
        </Text>
      </Group>

      {novel && (
        <Group title="Appearance">
          {auth.status === 'signedIn' ? (
            <>
              <View style={styles.chipWrap}>
                <Chip label="Dark" icon="moon-outline" active={s.appearance === 'dark'} onPress={() => updateSettings({ appearance: 'dark' })} />
                <Chip label="Light" icon="sunny-outline" active={s.appearance === 'light'} onPress={() => updateSettings({ appearance: 'light' })} />
              </View>
              <Text style={styles.hint}>Dark or light colours while you read Light Novels. Saved with your account. Manga &amp; Manhwa is always dark.</Text>
            </>
          ) : (
            <Row
              icon="log-in-outline"
              title="Sign in to use Light mode"
              subtitle="ShadowMoon is dark by default. Once you sign in, you can choose Light for Light Novels, and the choice is saved to your account."
              onPress={() => router.push('/auth/login')}
            />
          )}
        </Group>
      )}

      {anime ? (
        <Group title="Watching">
          <Row
            icon="calendar-outline"
            title="Airing calendar"
            subtitle="Which episodes come out each day, Monday to Sunday, at your local time."
            onPress={() => router.push('/calendar')}
          />
          <Row
            icon="bookmark-outline"
            title="Save the manga when I finish"
            subtitle="When you mark an anime Completed, the manga or manhwa it is based on is saved to For later in your Manga & Manhwa library (if it is not there already)."
            right={<Switch value={s.saveSourceManga} onValueChange={(v) => updateSettings({ saveSourceManga: v })} trackColor={{ true: colors.accentStrong }} />}
          />
          <Row
            icon="play-circle-outline"
            title="Where episodes play"
            subtitle="ShadowMoon has no video of its own. Watch opens the official streaming site or app (Crunchyroll, Netflix, YouTube…) that AniList lists for each anime, and your episodes, progress and dates are kept here."
          />
        </Group>
      ) : novel ? (
        <Group title="Reading">
          <Text style={styles.label}>Text size</Text>
          <View style={styles.sizeRow}>
            <Pressable
              onPress={() => updateSettings({ novelFontSize: Math.max(NOVEL_FONT_SIZES.min, s.novelFontSize - 2) })}
              disabled={s.novelFontSize <= NOVEL_FONT_SIZES.min}
              style={[styles.sizeBtn, s.novelFontSize <= NOVEL_FONT_SIZES.min && { opacity: 0.35 }]}
              hitSlop={8}
            >
              <Ionicons name="remove" size={20} color={colors.text} />
            </Pressable>
            <Text style={[styles.sizeSample, { fontSize: s.novelFontSize }]}>Aa · {s.novelFontSize}</Text>
            <Pressable
              onPress={() => updateSettings({ novelFontSize: Math.min(NOVEL_FONT_SIZES.max, s.novelFontSize + 2) })}
              disabled={s.novelFontSize >= NOVEL_FONT_SIZES.max}
              style={[styles.sizeBtn, s.novelFontSize >= NOVEL_FONT_SIZES.max && { opacity: 0.35 }]}
              hitSlop={8}
            >
              <Ionicons name="add" size={20} color={colors.text} />
            </Pressable>
          </View>
          <Text style={styles.hint}>You can also change the size while reading.</Text>
        </Group>
      ) : (
        <Group title="Reading">
          <Text style={styles.label}>Reader mode</Text>
          <View style={styles.chipWrap}>
            {READER_MODES.map((m) => (
              <Chip key={m.key} label={m.label} active={s.readerMode === m.key} onPress={() => updateSettings({ readerMode: m.key })} />
            ))}
          </View>
          <Text style={styles.hint}>{READER_MODES.find((m) => m.key === s.readerMode)?.hint}</Text>

          <Row
            icon="cellular-outline"
            title="Data saver"
            subtitle="Load compressed images — faster on mobile data."
            right={<Switch value={s.dataSaver} onValueChange={(v) => updateSettings({ dataSaver: v })} trackColor={{ true: colors.accentStrong }} />}
          />
        </Group>
      )}

      {sources.length > 1 && (
        <Group title="Source">
          <View style={styles.chipWrap}>
            {sources.map((p) => (
              <Chip
                key={p.id}
                label={p.name}
                leading={<SourceIcon name={p.name} iconUrl={p.iconUrl} />}
                active={activeProvider.id === p.id}
                onPress={() => updateSettings(novel ? { novelProvider: p.id } : { provider: p.id })}
              />
            ))}
          </View>
          <Text style={styles.hint}>{activeProvider.description} Your library keeps titles from every source.</Text>
        </Group>
      )}

      {!anime && (
        <Group title="Chapter language">
          <View style={styles.chipWrap}>
            {activeProvider.languages.map((l) => (
              <Chip key={l.code} label={l.label} active={s.language === l.code} onPress={() => updateSettings({ language: l.code })} />
            ))}
          </View>
          <Text style={styles.hint}>Only titles with chapters translated into this language are shown.</Text>
        </Group>
      )}

      <Group title="Updates">
        <Text style={styles.label}>{anime ? 'Check for new episodes every' : 'Check for new chapters every'}</Text>
        <View style={styles.chipWrap}>
          {UPDATE_INTERVALS.map((u) => (
            <Chip
              key={u.minutes}
              label={u.label}
              active={s.autoUpdateMinutes === u.minutes}
              onPress={() => updateSettings({ autoUpdateMinutes: u.minutes })}
            />
          ))}
        </View>
        <Text style={styles.hint}>Checks run when you open ShadowMoon or return to it. Pull down on the {anime ? 'Calendar' : 'Updates'} tab to check any time.</Text>
      </Group>

      <Group title="Content">
        <Row
          icon="eye-off-outline"
          title="Show mature titles"
          subtitle="Include 18+ titles (erotica and adult) in Discover and Search. Off by default."
          right={<Switch value={s.showMature} onValueChange={toggleMature} trackColor={{ true: colors.accentStrong }} />}
        />
      </Group>

      <Group title="Storage">
        <Row icon="images-outline" title="Clear image cache" onPress={clearCache} />
        <Row icon="trash-outline" title="Reset library & progress" danger onPress={confirmReset} />
      </Group>

      <Group title="About">
        {anime && (
          <Row
            icon="globe-outline"
            title="Anime information: AniList"
            subtitle="Free and community-run: airing times, episodes and official streaming links."
            onPress={() => WebBrowser.openBrowserAsync('https://anilist.co')}
          />
        )}
        {s.contentKind === 'manga' && (
          <Row
            icon="globe-outline"
            title="Content source: MangaDex"
            subtitle="Free, community-run and ad-free. Consider supporting the scanlation groups."
            onPress={() => WebBrowser.openBrowserAsync('https://mangadex.org')}
          />
        )}
        <Row icon="moon-outline" title="ShadowMoon" subtitle={`Version ${Constants.expoConfig?.version ?? '1.0.0'} · no ads, no tracking`} />
        <Row
          icon={diagnostics.lastUnexpectedExit ? 'warning-outline' : 'bug-outline'}
          title="Diagnostics"
          subtitle={
            diagnostics.lastUnexpectedExit
              ? 'The app closed unexpectedly last time. Tap to see what it was doing.'
              : diagnostics.problems.length > 0
                ? `${diagnostics.problems.length} saved ${diagnostics.problems.length === 1 ? 'problem' : 'problems'} to look at later.`
                : 'Problems are saved here so they can be fixed later.'
          }
          danger={!!diagnostics.lastUnexpectedExit}
          onPress={() => router.push('/diagnostics')}
        />
        <Row
          icon="cloud-download-outline"
          title="App updates"
          subtitle="Check for a new version and watch it download."
          onPress={() => router.push('/app-update')}
        />
      </Group>

    </ScrollView>
  );
}

function syncSubtitle(sync: SyncApi): string {
  if (sync.status === 'syncing') return 'Syncing…';
  if (sync.status === 'error') return `Could not sync (${sync.error ?? 'unknown error'}). Tap to try again.`;
  return sync.lastSyncedAt ? `Up to date · ${timeAgo(sync.lastSyncedAt)}. Tap to sync now.` : 'Tap to sync now.';
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  useScheme();
  return (
    <View style={{ marginBottom: spacing.xl }}>
      <Text style={styles.groupTitle}>{title}</Text>
      <View style={styles.group}>{children}</View>
    </View>
  );
}

function Row({ icon, leading, title, subtitle, right, onPress, danger }: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  /** Shown instead of the icon (for example a profile picture). */
  leading?: React.ReactNode;
  title: string;
  subtitle?: string;
  right?: React.ReactNode;
  onPress?: () => void;
  danger?: boolean;
}) {
  useScheme();
  return (
    <Pressable onPress={onPress} disabled={!onPress} style={({ pressed }) => [styles.row, pressed && { opacity: 0.7 }]}>
      {leading ?? <Ionicons name={icon} size={20} color={danger ? colors.danger : colors.accent} />}
      <View style={{ flex: 1 }}>
        <Text style={[styles.rowTitle, danger && { color: colors.danger }]}>{title}</Text>
        {subtitle ? <Text style={styles.rowSub}>{subtitle}</Text> : null}
      </View>
      {right ?? (onPress ? <Ionicons name="chevron-forward" size={18} color={colors.textDim} /> : null)}
    </Pressable>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  groupTitle: {
    color: colors.textMuted,
    fontSize: 13,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    marginBottom: spacing.sm,
    marginLeft: 4,
  },
  group: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
  },
  label: { color: colors.text, fontSize: 15, fontWeight: '600', marginBottom: spacing.sm },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', rowGap: spacing.sm },
  hint: { color: colors.textMuted, fontSize: 12, marginTop: spacing.sm, lineHeight: 17 },
  sizeRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  sizeBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceAlt,
  },
  sizeSample: { flex: 1, color: colors.text, textAlign: 'center', fontWeight: '600' },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.md },
  rowTitle: { color: colors.text, fontSize: 15, fontWeight: '600' },
  rowSub: { color: colors.textMuted, fontSize: 12, marginTop: 2, lineHeight: 16 },
}));
