/**
 * Discover for anime: what you are watching, what airs this season, what is trending, what is coming, and the
 * all-time favourites. Lists come straight from AniList (src/providers/anilistAnime.ts).
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAsync } from '../../hooks/useAsync';
import { browseAnime, seasonOf, type AnimeFilter } from '../../providers/anilistAnime';
import type { Manga, SortOrder } from '../../providers/types';
import { useScheme } from '../../store/appearance';
import { progressOf, useKindLibrary, useSettings, type LibraryEntry } from '../../store/library';
import { colors, radius, spacing, themedStyles } from '../../theme';
import { clockOfSeconds } from '../../utils/animeTime';
import { openTitle } from '../../utils/titleActions';
import { MangaCard } from '../MangaCard';
import { ProgressBar, SectionHeader } from '../ui';

interface Section {
  key: string;
  title: string;
  subtitle: string;
  filter: (now: Date) => Omit<AnimeFilter, 'adult'>;
  /** "See all" opens Search with this order (when Search can show the same list). */
  seeAll?: SortOrder;
}

const SECTIONS: Section[] = [
  {
    key: 'season',
    title: 'Airing This Season',
    subtitle: 'New episodes every week',
    filter: (now) => {
      const { season, year } = seasonOf(now);
      return { sort: 'POPULARITY_DESC', season, seasonYear: year };
    },
  },
  { key: 'trending', title: 'Trending Now', subtitle: 'What everyone is watching', filter: () => ({ sort: 'TRENDING_DESC' }) },
  { key: 'upcoming', title: 'Coming Soon', subtitle: 'Not out yet', filter: () => ({ sort: 'POPULARITY_DESC', status: 'NOT_YET_RELEASED' }) },
  { key: 'rated', title: 'Top Rated', subtitle: 'Highest AniList scores', filter: () => ({ sort: 'SCORE_DESC' }), seeAll: 'rating' },
  { key: 'popular', title: 'All-Time Popular', subtitle: 'The anime most people have seen', filter: () => ({ sort: 'POPULARITY_DESC' }), seeAll: 'followedCount' },
];

export function AnimeDiscover() {
  useScheme();
  const insets = useSafeAreaInsets();
  const library = useKindLibrary();
  const [refreshKey, setRefreshKey] = useState(0);

  const watching = useMemo(
    () => library.filter((e) => e.status === 'reading').sort((a, b) => (b.lastReadAt ?? b.addedAt) - (a.lastReadAt ?? a.addedAt)).slice(0, 10),
    [library],
  );

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={{ paddingTop: insets.top + spacing.md, paddingBottom: spacing.xl }}
      refreshControl={<RefreshControl refreshing={false} onRefresh={() => setRefreshKey((k) => k + 1)} tintColor={colors.accent} />}
    >
      <View style={styles.hero}>
        <View style={styles.logo}>
          <Ionicons name="moon" size={22} color={colors.moon} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.appName}>ShadowMoon</Text>
          <Text style={styles.tagline}>Anime · watch officially, track it here</Text>
        </View>
        <Pressable onPress={() => router.push('/search')} hitSlop={12} style={styles.searchBtn} accessibilityLabel="Search anime">
          <Ionicons name="search" size={20} color={colors.text} />
        </Pressable>
      </View>

      {watching.length > 0 && (
        <>
          <SectionHeader title="Continue Watching" subtitle="Pick up where you left off" />
          <FlatList
            horizontal
            data={watching}
            keyExtractor={(e) => e.id}
            renderItem={({ item }) => <WatchingCard entry={item} />}
            contentContainerStyle={{ paddingHorizontal: spacing.lg, gap: spacing.md }}
            showsHorizontalScrollIndicator={false}
          />
        </>
      )}

      {SECTIONS.map((s) => (
        <AnimeSection key={s.key} section={s} refreshKey={refreshKey} />
      ))}

      <Text style={styles.credit}>Anime information from AniList</Text>
    </ScrollView>
  );
}

function AnimeSection({ section, refreshKey }: { section: Section; refreshKey: number }) {
  useScheme();
  const [settings] = useSettings();
  const { data, loading, error, reload } = useAsync<Manga[]>(
    async () => (await browseAnime({ ...section.filter(new Date()), adult: settings.showMature, perPage: 15 })).items,
    [section.key, settings.showMature, refreshKey],
  );
  return (
    <View>
      <SectionHeader
        title={section.title}
        subtitle={section.subtitle}
        right={
          section.seeAll ? (
            <Pressable hitSlop={10} onPress={() => router.push({ pathname: '/search', params: { order: section.seeAll } })}>
              <Text style={styles.seeAll}>See all</Text>
            </Pressable>
          ) : undefined
        }
      />
      {loading ? (
        <View style={styles.placeholderRow}>
          <ActivityIndicator color={colors.accent} />
        </View>
      ) : error ? (
        <Pressable style={styles.placeholderRow} onPress={reload}>
          <Text style={{ color: colors.textMuted, textAlign: 'center', paddingHorizontal: spacing.xl }}>
            Couldn&apos;t load · tap to retry{'\n'}
            <Text style={{ fontSize: 12, color: colors.textDim }}>{error}</Text>
          </Text>
        </Pressable>
      ) : (
        <FlatList
          horizontal
          data={data}
          keyExtractor={(m) => m.id}
          renderItem={({ item }) => <MangaCard manga={item} width={118} />}
          contentContainerStyle={{ paddingHorizontal: spacing.lg, gap: spacing.md }}
          showsHorizontalScrollIndicator={false}
        />
      )}
    </View>
  );
}

function WatchingCard({ entry }: { entry: LibraryEntry }) {
  useScheme();
  const { percent, read, total } = progressOf(entry);
  const resume = entry.resume?.key ? entry.resume : null;
  const where = resume
    ? `Stopped: Ep ${resume.key!.replace(/^ep-/, '')} at ${clockOfSeconds(resume.seconds)}`
    : read > 0
      ? `Watched ${read}${total ? ` of ${total}` : ''}`
      : 'Not started';
  return (
    <Pressable style={({ pressed }) => [styles.card, pressed && { opacity: 0.8 }]} onPress={() => openTitle(entry.id)}>
      <Image source={entry.coverUrl || undefined} style={styles.cover} contentFit="cover" recyclingKey={entry.id} />
      <View style={{ flex: 1, justifyContent: 'space-between', paddingVertical: 2 }}>
        <View>
          <Text style={styles.cardTitle} numberOfLines={2}>{entry.title}</Text>
          <Text style={styles.cardMeta}>{where}</Text>
          {entry.newChapters > 0 ? <Text style={styles.cardNew}>+{entry.newChapters} new</Text> : null}
        </View>
        <View>
          <View style={styles.cardRow}>
            <Ionicons name="play-circle" size={16} color={colors.accent} />
            <Text style={styles.cardAction}>Continue</Text>
            <Text style={styles.cardPercent}>{total > 0 ? `${percent}%` : ''}</Text>
          </View>
          <ProgressBar percent={percent} style={{ marginTop: 6 }} />
        </View>
      </View>
    </Pressable>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  hero: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.lg, gap: spacing.md },
  logo: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: colors.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
  },
  appName: { color: colors.text, fontSize: 26, fontWeight: '900', letterSpacing: 0.3 },
  tagline: { color: colors.textMuted, fontSize: 13 },
  searchBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  seeAll: { color: colors.accent, fontWeight: '700', fontSize: 14 },
  placeholderRow: { height: 200, alignItems: 'center', justifyContent: 'center' },
  card: {
    width: 290,
    flexDirection: 'row',
    gap: spacing.md,
    padding: spacing.sm,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
  },
  cover: { width: 70, height: 100, borderRadius: radius.sm, backgroundColor: colors.surfaceAlt },
  cardTitle: { color: colors.text, fontSize: 15, fontWeight: '700' },
  cardMeta: { color: colors.textMuted, fontSize: 12, marginTop: 3 },
  cardNew: { color: colors.danger, fontSize: 12, fontWeight: '800', marginTop: 2 },
  cardRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  cardAction: { color: colors.accent, fontWeight: '700', fontSize: 13 },
  cardPercent: { color: colors.textMuted, fontSize: 12, marginLeft: 'auto' },
  credit: { color: colors.textDim, textAlign: 'center', fontSize: 12, marginTop: spacing.xl },
}));
