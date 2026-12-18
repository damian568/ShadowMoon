/**
 * "Seasons" on the anime page: every season of the series (and its movies), in the order they came out, with the one
 * open now marked, and each one's place in your library. Spin-offs and side stories are listed under "Related".
 * Tapping one opens it. The series comes from AniList (see `getSeasons` in src/providers/anilistAnime.ts).
 */
import { Image } from 'expo-image';
import { router } from 'expo-router';
import React, { useMemo } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';

import { useAsync } from '../../hooks/useAsync';
import { FORMAT_LABELS, getSeasons, relatedAnimeOf, type AnimeDetails, type SeasonItem } from '../../providers/anilistAnime';
import { useScheme } from '../../store/appearance';
import { progressOf, useEntry, useSettings } from '../../store/library';
import { animeStatusLabels, colors, radius, spacing, statusColors, themedStyles } from '../../theme';

const RELATION_LABELS: Record<string, string> = {
  SIDE_STORY: 'Side story',
  SPIN_OFF: 'Spin-off',
  ALTERNATIVE: 'Other version',
  PARENT: 'Main story',
  SUMMARY: 'Recap',
};

const CARD_WIDTH = 108;

export function SeasonsCard({ details }: { details: AnimeDetails }) {
  useScheme();
  const [settings] = useSettings();
  const currentId = details.manga.id;
  const q = useAsync<SeasonItem[]>(() => getSeasons(details), [details.raw.id], `Anime seasons (AniList, ${currentId})`);
  const seasons = useMemo(
    () => (q.data ?? []).filter((s) => s.id === currentId || settings.showMature || !s.isAdult),
    [q.data, currentId, settings.showMature],
  );
  const related = useMemo(
    () => relatedAnimeOf(details.raw).filter((r) => (settings.showMature || !r.item.isAdult) && !seasons.some((s) => s.id === r.item.id)),
    [details.raw, settings.showMature, seasons],
  );
  const position = seasons.findIndex((s) => s.id === currentId);

  // A single anime with nothing related: no card at all. Errors stay quiet (they are saved in Diagnostics).
  if (!q.loading && seasons.length <= 1 && related.length === 0) return null;

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <Text style={styles.title}>Seasons</Text>
        {seasons.length > 1 && position >= 0 ? <Text style={styles.count}>{position + 1} of {seasons.length}</Text> : null}
      </View>
      {q.loading && !q.data ? (
        <ActivityIndicator color={colors.accent} style={{ marginVertical: spacing.lg }} />
      ) : seasons.length > 1 ? (
        <FlatList
          horizontal
          data={seasons}
          keyExtractor={(s) => s.id}
          renderItem={({ item, index }) => <SeasonCard item={item} number={index + 1} current={item.id === currentId} />}
          contentContainerStyle={{ gap: spacing.md }}
          showsHorizontalScrollIndicator={false}
          // Start with the open season in view.
          initialScrollIndex={Math.max(0, position - 1)}
          getItemLayout={(_, index) => ({ length: CARD_WIDTH + spacing.md, offset: (CARD_WIDTH + spacing.md) * index, index })}
        />
      ) : (
        <Text style={styles.empty}>This is the only season so far.</Text>
      )}

      {related.length > 0 && (
        <>
          <Text style={[styles.title, { marginTop: spacing.lg, fontSize: 14 }]}>Related</Text>
          <FlatList
            horizontal
            data={related}
            keyExtractor={(r) => r.item.id}
            renderItem={({ item }) => <SeasonCard item={item.item} label={RELATION_LABELS[item.relation] ?? 'Related'} />}
            contentContainerStyle={{ gap: spacing.md, marginTop: spacing.sm }}
            showsHorizontalScrollIndicator={false}
          />
        </>
      )}
    </View>
  );
}

function SeasonCard({ item, number, current, label }: { item: SeasonItem; number?: number; current?: boolean; label?: string }) {
  useScheme();
  const entry = useEntry(item.id);
  const { percent, read } = progressOf(entry);
  const meta = [FORMAT_LABELS[item.format ?? ''] ?? null, item.year ? String(item.year) : 'TBA', item.episodes ? `${item.episodes} ep` : null]
    .filter(Boolean)
    .join(' · ');
  return (
    <Pressable
      onPress={() => !current && router.push({ pathname: '/anime/[id]', params: { id: item.id } })}
      disabled={current}
      style={({ pressed }) => [{ width: CARD_WIDTH, opacity: pressed ? 0.8 : 1 }]}
      accessibilityLabel={current ? `${item.title}, open now` : `Open ${item.title}`}
    >
      <View style={[styles.cover, current && styles.coverCurrent]}>
        <Image source={item.coverUrl || undefined} style={StyleSheet.absoluteFill} contentFit="cover" recyclingKey={item.id} transition={150} />
        <View style={styles.badge}>
          <Text style={styles.badgeText}>{label ?? (current ? 'Now' : `#${number}`)}</Text>
        </View>
        {read > 0 && (
          <View style={styles.progressWrap}>
            <View style={[styles.progress, { width: `${percent}%`, backgroundColor: entry?.status ? statusColors[entry.status] : colors.accent }]} />
          </View>
        )}
      </View>
      <Text style={styles.name} numberOfLines={2}>{item.title}</Text>
      <Text style={styles.meta} numberOfLines={1}>{item.status === 'NOT_YET_RELEASED' ? `${meta} · Upcoming` : meta}</Text>
      {entry?.status ? (
        <View style={styles.statusRow}>
          <View style={[styles.dot, { backgroundColor: statusColors[entry.status] }]} />
          <Text style={styles.statusText} numberOfLines={1}>{animeStatusLabels[entry.status]}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  card: {
    marginHorizontal: spacing.lg,
    marginTop: spacing.md,
    padding: spacing.lg,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
  },
  header: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: spacing.sm },
  title: { color: colors.text, fontSize: 16, fontWeight: '800' },
  count: { color: colors.textMuted, fontSize: 12, fontWeight: '700' },
  empty: { color: colors.textMuted, fontSize: 13 },
  cover: {
    width: CARD_WIDTH,
    height: CARD_WIDTH * 1.45,
    borderRadius: radius.md,
    overflow: 'hidden',
    backgroundColor: colors.surfaceAlt,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  coverCurrent: { borderColor: colors.accent },
  badge: { position: 'absolute', top: 6, left: 6, backgroundColor: 'rgba(10,10,20,0.75)', borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 },
  badgeText: { color: '#fff', fontSize: 10, fontWeight: '800' },
  progressWrap: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 4, backgroundColor: 'rgba(10,10,20,0.6)' },
  progress: { height: 4 },
  name: { color: colors.text, fontSize: 12, fontWeight: '700', marginTop: 6, lineHeight: 16 },
  meta: { color: colors.textMuted, fontSize: 11, marginTop: 2 },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  statusText: { color: colors.textMuted, fontSize: 11, fontWeight: '600' },
}));
