import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useFocusEffect } from 'expo-router';
import React, { useCallback, useMemo, useState } from 'react';
import { FlatList, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { MangaCard } from '../../components/MangaCard';
import { Button, Chip, EmptyState } from '../../components/ui';
import { progressOf, useKindLibrary, useSettings, type LibraryEntry, type ReadingStatus } from '../../store/library';
import { useScheme } from '../../store/appearance';
import { animeStatusLabels, colors, radius, spacing, statusColors, themedStyles } from '../../theme';

type Filter = 'all' | 'favorite' | ReadingStatus;
type Sort = 'recent' | 'title' | 'progress' | 'added';

type FilterChip = { key: Filter; label: string; icon: React.ComponentProps<typeof Ionicons>['name']; color: string };

// Functions, so the colours are read from the live palette each time (they change with Dark/Light).
const filters = (): FilterChip[] => [
  { key: 'all', label: 'All', icon: 'albums', color: colors.accent },
  { key: 'favorite', label: 'Favourites', icon: 'heart', color: colors.favorite },
  { key: 'reading', label: 'Reading', icon: 'book', color: statusColors.reading },
  { key: 'completed', label: 'Done', icon: 'checkmark-done', color: statusColors.completed },
  { key: 'later', label: 'For later', icon: 'bookmark', color: statusColors.later },
];

/** Anime: Watching, Planned, Completed and Dropped. */
const animeFilters = (): FilterChip[] => [
  { key: 'all', label: 'All', icon: 'albums', color: colors.accent },
  { key: 'favorite', label: 'Favourites', icon: 'heart', color: colors.favorite },
  { key: 'reading', label: animeStatusLabels.reading, icon: 'play-circle', color: statusColors.reading },
  { key: 'later', label: animeStatusLabels.later, icon: 'bookmark', color: statusColors.later },
  { key: 'completed', label: animeStatusLabels.completed, icon: 'checkmark-done', color: statusColors.completed },
  { key: 'dropped', label: animeStatusLabels.dropped, icon: 'close-circle', color: statusColors.dropped },
];

const SORTS: { key: Sort; label: string }[] = [
  { key: 'recent', label: 'Recently read' },
  { key: 'progress', label: 'Progress' },
  { key: 'title', label: 'Title' },
  { key: 'added', label: 'Date added' },
];

const COLUMNS = 3;

export default function LibraryScreen() {
  useScheme();
  const all = useKindLibrary();
  const [settings] = useSettings();
  const anime = settings.contentKind === 'anime';
  const { width } = useWindowDimensions();
  const cardWidth = Math.floor((width - spacing.lg * 2 - spacing.md * (COLUMNS - 1)) / COLUMNS);
  const [filter, setFilter] = useState<Filter>('all');
  const [sort, setSort] = useState<Sort>('recent');

  // Select mode: pick titles, then switch them to another source (see src/app/switch-source.tsx).
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const toggle = useCallback((id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);
  const stopSelecting = useCallback(() => {
    setSelecting(false);
    setSelected(new Set());
  }, []);
  // Leaving the tab (for example to the switch screen) ends select mode.
  useFocusEffect(useCallback(() => stopSelecting, [stopSelecting]));

  const counts = useMemo(() => {
    const c: Record<Filter, number> = { all: all.length, favorite: 0, reading: 0, completed: 0, later: 0, dropped: 0 };
    for (const e of all) {
      if (e.favorite) c.favorite++;
      if (e.status) c[e.status]++;
    }
    return c;
  }, [all]);

  const stats = useMemo(() => {
    let read = 0;
    let total = 0;
    for (const e of all) {
      const p = progressOf(e);
      read += p.read;
      total += p.total;
    }
    return { read, total, percent: total ? Math.round((read / total) * 100) : 0 };
  }, [all]);

  const list = useMemo(() => {
    const filtered = all.filter((e) =>
      filter === 'all' ? true : filter === 'favorite' ? e.favorite : e.status === filter,
    );
    const by: Record<Sort, (a: LibraryEntry, b: LibraryEntry) => number> = {
      recent: (a, b) => (b.lastReadAt ?? b.addedAt) - (a.lastReadAt ?? a.addedAt),
      title: (a, b) => a.title.localeCompare(b.title),
      progress: (a, b) => progressOf(b).percent - progressOf(a).percent,
      added: (a, b) => b.addedAt - a.addedAt,
    };
    return filtered.sort(by[sort]);
  }, [all, filter, sort]);

  // Only the titles on screen count: one picked and then hidden by another filter is not switched by surprise.
  const picked = useMemo(() => list.filter((e) => selected.has(e.id)).map((e) => e.id), [list, selected]);

  const cycleSort = () => setSort((s) => SORTS[(SORTS.findIndex((x) => x.key === s) + 1) % SORTS.length].key);

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <View style={styles.statsCard}>
        <Stat value={String(all.length)} label="Titles" />
        <View style={styles.divider} />
        <Stat value={stats.read.toLocaleString()} label={anime ? 'Episodes watched' : 'Chapters read'} />
        <View style={styles.divider} />
        <Stat value={`${stats.percent}%`} label="Overall" />
      </View>

      <View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
          {(anime ? animeFilters() : filters()).map((f) => (
            <Chip
              key={f.key}
              label={f.label}
              icon={f.icon}
              color={f.color}
              active={filter === f.key}
              count={counts[f.key]}
              onPress={() => setFilter(f.key)}
            />
          ))}
        </ScrollView>
      </View>

      <View style={styles.toolRow}>
        <Pressable onPress={cycleSort} style={styles.sortRow} hitSlop={8}>
          <Ionicons name="swap-vertical" size={16} color={colors.textMuted} />
          <Text style={styles.sortText}>{SORTS.find((s) => s.key === sort)?.label}</Text>
        </Pressable>
        {/* Anime has one source, so there is nothing to switch to. */}
        {all.length > 0 && !anime && (
          <Pressable onPress={() => (selecting ? stopSelecting() : setSelecting(true))} style={styles.sortRow} hitSlop={8} accessibilityLabel={selecting ? 'Cancel selecting' : 'Select titles'}>
            <Ionicons name={selecting ? 'close-circle-outline' : 'checkmark-circle-outline'} size={18} color={colors.accent} />
            <Text style={[styles.sortText, { color: colors.accent }]}>{selecting ? 'Cancel' : 'Select'}</Text>
          </Pressable>
        )}
      </View>

      <FlatList
        data={list}
        keyExtractor={(e) => e.id}
        numColumns={COLUMNS}
        extraData={selected}
        // A big library keeps only the cards near the screen alive (each holds a cover picture).
        initialNumToRender={12}
        maxToRenderPerBatch={9}
        windowSize={7}
        removeClippedSubviews
        renderItem={({ item }) => (
          <MangaCard
            manga={item}
            width={cardWidth}
            subtitle={subtitleFor(item, anime)}
            selecting={selecting}
            selected={selected.has(item.id)}
            onToggle={toggle}
          />
        )}
        columnWrapperStyle={{ gap: spacing.md, paddingHorizontal: spacing.lg }}
        contentContainerStyle={{ gap: spacing.lg, paddingBottom: selecting ? 110 : spacing.xl, flexGrow: 1 }}
        ListEmptyComponent={
          <EmptyState
            icon={filter === 'favorite' ? 'heart-outline' : 'library-outline'}
            title={all.length ? 'Nothing here yet' : 'Your library is empty'}
            message={
              all.length
                ? 'Titles you mark with this status will show up here.'
                : anime
                  ? 'Open any anime and tap ♥ Favourite, Watching, Planned, Completed or Dropped to add it.'
                  : 'Open any title and tap ♥ Favourite, Reading, Done or For later to add it.'
            }
            action={
              all.length ? null : (
                <Button label="Discover titles" icon="compass" onPress={() => router.push('/')} style={{ marginTop: spacing.lg }} />
              )
            }
          />
        }
      />
      {selecting && (
        <View style={styles.selectBar}>
          <Text style={styles.selectCount}>{picked.length === 0 ? 'Tap titles to pick them' : `${picked.length} selected`}</Text>
          <Button
            label="Switch source"
            icon="swap-horizontal"
            disabled={picked.length === 0}
            onPress={() => router.push({ pathname: '/switch-source', params: { ids: JSON.stringify(picked) } })}
          />
        </View>
      )}
    </View>
  );
}

function subtitleFor(e: LibraryEntry, anime: boolean): string {
  const { percent, read, total } = progressOf(e);
  if (anime) {
    if (read === 0) return total > 0 ? `${total} episodes` : 'Not started';
    return total > 0 ? `Ep ${read}/${total} · ${percent}%` : `${read} watched`;
  }
  if (total === 0) return read > 0 ? `${read} read` : 'Not started';
  if (read === 0) return `${total} chapters`;
  return `${percent}% · ${read}/${total}`;
}

function Stat({ value, label }: { value: string; label: string }) {
  useScheme();
  return (
    <View style={{ flex: 1, alignItems: 'center' }}>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  statsCard: {
    flexDirection: 'row',
    marginHorizontal: spacing.lg,
    marginTop: spacing.sm,
    paddingVertical: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
  },
  divider: { width: 1, backgroundColor: colors.border },
  statValue: { color: colors.text, fontSize: 20, fontWeight: '800' },
  statLabel: { color: colors.textMuted, fontSize: 12, marginTop: 2 },
  chips: { paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  toolRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingRight: spacing.lg },
  sortRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingLeft: spacing.lg,
    paddingBottom: spacing.md,
    alignSelf: 'flex-start',
  },
  selectBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    padding: spacing.lg,
    gap: spacing.sm,
    backgroundColor: colors.bg,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  selectCount: { color: colors.textMuted, fontSize: 13, fontWeight: '600', textAlign: 'center' },
  sortText: { color: colors.textMuted, fontSize: 13, fontWeight: '600' },
}));
