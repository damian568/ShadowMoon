/**
 * "Seasons" on the anime page: every season of the series (and its movies), in the order they came out, with the one
 * open now marked, and each one's place in your library. Spin-offs and side stories are listed under "Related".
 * Tapping one opens it. The series comes from AniList (see `getSeasons` in src/providers/anilistAnime.ts).
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useAsync } from '../../hooks/useAsync';
import { FORMAT_LABELS, getSeasons, relatedAnimeOf, seasonToMark, type AnimeDetails, type SeasonItem } from '../../providers/anilistAnime';
import { useScheme } from '../../store/appearance';
import { progressOf, useEntry, useLibrary, useSettings } from '../../store/library';
import { animeStatusLabels, colors, radius, spacing, statusColors, themedStyles } from '../../theme';
import { Button } from '../ui';
import { Sheet } from './EditSheets';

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
  const [picking, setPicking] = useState(false);

  // A single anime with nothing related: no card at all. Errors stay quiet (they are saved in Diagnostics).
  if (!q.loading && seasons.length <= 1 && related.length === 0) return null;

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <Text style={styles.title}>Seasons</Text>
        {seasons.length > 1 && position >= 0 ? <Text style={styles.count}>{position + 1} of {seasons.length}</Text> : null}
      </View>
      {seasons.length > 1 && (
        <Pressable onPress={() => setPicking(true)} hitSlop={8} style={styles.watchedBtn}>
          <Ionicons name="checkmark-done-circle-outline" size={18} color={colors.accent} />
          <Text style={styles.watchedText}>I&apos;ve watched…</Text>
        </Pressable>
      )}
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
      {picking && <WatchedSeasonsSheet seasons={seasons} currentId={currentId} onClose={() => setPicking(false)} />}
    </View>
  );
}

/**
 * Tick the seasons you have already watched. A ticked season gets every episode marked and goes to Completed (Watching
 * while it still airs); an unticked one is cleared. Your start and finish days are left alone.
 */
function WatchedSeasonsSheet({ seasons, currentId, onClose }: { seasons: SeasonItem[]; currentId: string; onClose: () => void }) {
  useScheme();
  const lib = useLibrary();
  const isWatched = (id: string) => lib.state.entries[id]?.status === 'completed';
  const [ticked, setTicked] = useState<ReadonlySet<string>>(() => new Set(seasons.filter((s) => isWatched(s.id)).map((s) => s.id)));
  const [saving, setSaving] = useState(false);
  const current = seasons.findIndex((s) => s.id === currentId);
  const canTick = (s: SeasonItem) => s.status !== 'NOT_YET_RELEASED';

  const toggle = (id: string) =>
    setTicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  /** Every season before the open one (the usual case: "I have seen everything up to here"). */
  const tickBefore = () => setTicked((prev) => new Set([...prev, ...seasons.slice(0, current).filter(canTick).map((s) => s.id)]));

  const save = async () => {
    setSaving(true);
    const failed: string[] = [];
    try {
      for (const s of seasons) {
        const want = ticked.has(s.id);
        if (want === isWatched(s.id)) continue;
        try {
          if (want) {
            const mark = await seasonToMark(s);
            if (mark) lib.setSeasonWatched(mark.lite, mark.keys, true);
          } else {
            const e = lib.state.entries[s.id];
            if (e) lib.setSeasonWatched(e, e.readChapters, false);
          }
        } catch {
          failed.push(s.title);
        }
      }
    } finally {
      setSaving(false);
    }
    if (failed.length > 0) Alert.alert('Some seasons were not saved', `AniList did not answer for: ${failed.join(', ')}. Try again in a minute.`);
    onClose();
  };

  return (
    <Sheet visible title="Seasons I have watched" onClose={onClose}>
      <ScrollView style={{ maxHeight: 420 }}>
        {seasons.map((s, i) => {
          const on = ticked.has(s.id);
          const enabled = canTick(s);
          return (
            <Pressable
              key={s.id}
              onPress={() => enabled && toggle(s.id)}
              disabled={!enabled || saving}
              style={({ pressed }) => [styles.pickRow, (!enabled || pressed) && { opacity: enabled ? 0.7 : 0.4 }]}
            >
              <Image source={s.coverUrl || undefined} style={styles.pickCover} contentFit="cover" recyclingKey={s.id} />
              <View style={{ flex: 1 }}>
                <Text style={styles.pickTitle} numberOfLines={2}>{s.title}</Text>
                <Text style={styles.meta}>
                  #{i + 1} · {[FORMAT_LABELS[s.format ?? ''], s.year ?? 'TBA', s.episodes ? `${s.episodes} ep` : null].filter(Boolean).join(' · ')}
                  {s.id === currentId ? ' · this one' : ''}
                  {!enabled ? ' · not out yet' : ''}
                </Text>
              </View>
              <Ionicons name={on ? 'checkmark-circle' : 'ellipse-outline'} size={26} color={on ? colors.success : colors.textDim} />
            </Pressable>
          );
        })}
      </ScrollView>
      <Text style={styles.hint}>Ticked seasons get every episode marked watched and go to Completed. Your start and finish days are left as they are.</Text>
      <View style={styles.pickButtons}>
        {current > 0 && (
          <Button label="All before this one" icon="play-back-outline" variant="secondary" onPress={tickBefore} disabled={saving} style={{ flex: 1 }} />
        )}
        <Button label="Save" icon="checkmark" onPress={save} loading={saving} style={{ flex: 1 }} />
      </View>
    </Sheet>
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
  watchedBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', marginBottom: spacing.sm },
  watchedText: { color: colors.accent, fontWeight: '700', fontSize: 13 },
  pickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  pickCover: { width: 40, height: 58, borderRadius: radius.sm, backgroundColor: colors.surfaceAlt },
  pickTitle: { color: colors.text, fontSize: 14, fontWeight: '700' },
  hint: { color: colors.textMuted, fontSize: 12, marginTop: spacing.md, lineHeight: 17 },
  pickButtons: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md },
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
