/**
 * Anime calendar: which episodes come out on each day of the week, Monday to Sunday, and at what time (the phone's own
 * time zone). "My anime" shows the anime in your library (not the dropped ones); "All" every anime airing that week.
 * The times come from AniList's airing schedule (see src/providers/anilistAnime.ts).
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { useFocusEffect } from 'expo-router';
import React, { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { MangaCard } from '../../components/MangaCard';
import { Chip, EmptyState, ErrorView, SectionHeader } from '../../components/ui';
import { useAsync } from '../../hooks/useAsync';
import { getAiringSchedule, type AiringSlot } from '../../providers/anilistAnime';
import { useScheme } from '../../store/appearance';
import { useKindLibrary, useLibrary, type LibraryEntry } from '../../store/library';
import { useUpdates } from '../../store/updates';
import { colors, radius, spacing, statusColors, themedStyles } from '../../theme';
import { addWeeks, clockTime, countdown, DAY_MS, groupByWeekday, shortDay, weekStart, weekdayOf, WEEKDAYS } from '../../utils/animeTime';
import { openTitle } from '../../utils/titleActions';

type Scope = 'mine' | 'all';

export default function CalendarScreen() {
  useScheme();
  const { state } = useLibrary();
  const library = useKindLibrary();
  const updates = useUpdates();
  const showMature = state.settings.showMature;

  const [now, setNow] = useState(() => Date.now());
  useFocusEffect(
    useCallback(() => {
      setNow(Date.now());
    }, []),
  );
  const [week, setWeek] = useState(0);
  const start = addWeeks(weekStart(now), week);
  const end = addWeeks(start, 1);
  const isThisWeek = week === 0;
  const [day, setDay] = useState<number | null>(null);
  const shownDay = day ?? (isThisWeek ? weekdayOf(now / 1000) : 0);

  // Anime you follow: everything in the library except the ones you dropped.
  const mine = useMemo(() => new Map(library.filter((e) => e.status !== 'dropped').map((e) => [e.id, e])), [library]);
  const [scope, setScope] = useState<Scope | null>(null);
  const shownScope: Scope = scope ?? (mine.size > 0 ? 'mine' : 'all');

  const q = useAsync<AiringSlot[]>(() => getAiringSchedule(start / 1000, end / 1000), [start], 'Anime calendar (AniList)');

  const days = useMemo(() => {
    const slots = (q.data ?? []).filter((s) => (showMature || !s.isAdult) && (shownScope === 'all' || mine.has(s.animeId)));
    return groupByWeekday(slots);
  }, [q.data, showMature, shownScope, mine]);

  const fresh = useMemo(() => library.filter((e) => e.newChapters > 0).sort((a, b) => (b.lastUpdateFoundAt ?? 0) - (a.lastUpdateFoundAt ?? 0)), [library]);
  const list = days[shownDay] ?? [];

  const header = (
    <View>
      {fresh.length > 0 && (
        <>
          <SectionHeader title="New episodes" subtitle="Out since you last looked" />
          <FlatList
            horizontal
            data={fresh}
            keyExtractor={(e) => e.id}
            renderItem={({ item }) => <MangaCard manga={item} width={100} subtitle={newLabel(item)} />}
            contentContainerStyle={{ paddingHorizontal: spacing.lg, gap: spacing.md }}
            showsHorizontalScrollIndicator={false}
          />
        </>
      )}

      <View style={styles.weekRow}>
        <Pressable onPress={() => { setWeek((w) => w - 1); setDay(null); }} hitSlop={10} accessibilityLabel="Week before">
          <Ionicons name="chevron-back" size={22} color={colors.accent} />
        </Pressable>
        <Pressable onPress={() => { setWeek(0); setDay(null); }} style={{ flex: 1, alignItems: 'center' }}>
          <Text style={styles.weekTitle}>{week === 0 ? 'This week' : week === 1 ? 'Next week' : week === -1 ? 'Last week' : `${shortDay(start)} – ${shortDay(end - DAY_MS)}`}</Text>
          <Text style={styles.weekSub}>{`${shortDay(start)} – ${shortDay(end - DAY_MS)}`}</Text>
        </Pressable>
        <Pressable onPress={() => { setWeek((w) => w + 1); setDay(null); }} hitSlop={10} accessibilityLabel="Week after">
          <Ionicons name="chevron-forward" size={22} color={colors.accent} />
        </Pressable>
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.days}>
        {WEEKDAYS.map((name, i) => {
          const date = addDays(start, i);
          const active = i === shownDay;
          const today = isThisWeek && i === weekdayOf(now / 1000);
          return (
            <Pressable key={name} onPress={() => setDay(i)} style={[styles.day, active && styles.dayActive, today && !active && styles.dayToday]}>
              <Text style={[styles.dayName, active && styles.dayTextActive]}>{name.slice(0, 3)}</Text>
              <Text style={[styles.dayDate, active && styles.dayTextActive]}>{new Date(date).getDate()}</Text>
              <Text style={[styles.dayCount, active && styles.dayTextActive]}>{q.data ? days[i].length : '·'}</Text>
            </Pressable>
          );
        })}
      </ScrollView>

      <View style={styles.scopeRow}>
        <Chip label="My anime" icon="library-outline" active={shownScope === 'mine'} count={mine.size} onPress={() => setScope('mine')} />
        <Chip label="All airing" icon="globe-outline" active={shownScope === 'all'} onPress={() => setScope('all')} />
      </View>

      <Text style={styles.dayHeading}>
        {WEEKDAYS[shownDay]} · {shortDay(addDays(start, shownDay))}
        {isThisWeek && shownDay === weekdayOf(now / 1000) ? ' · Today' : ''}
      </Text>
    </View>
  );

  return (
    <FlatList
      style={{ flex: 1, backgroundColor: colors.bg }}
      data={q.data ? list : []}
      keyExtractor={(s) => `${s.animeId}-${s.episode}`}
      ListHeaderComponent={header}
      renderItem={({ item }) => <SlotRow slot={item} entry={mine.get(item.animeId)} now={now} />}
      contentContainerStyle={{ paddingBottom: spacing.xl, flexGrow: 1 }}
      refreshControl={
        <RefreshControl
          refreshing={q.refreshing}
          onRefresh={() => {
            setNow(Date.now());
            q.refresh();
            void updates.checkNow();
          }}
          tintColor={colors.accent}
        />
      }
      ListEmptyComponent={
        q.loading ? (
          <ActivityIndicator color={colors.accent} style={{ marginTop: spacing.xl }} />
        ) : q.error ? (
          <ErrorView message={q.error} onRetry={q.reload} />
        ) : (
          <EmptyState
            icon="calendar-outline"
            title="Nothing on this day"
            message={
              shownScope === 'mine'
                ? mine.size === 0
                  ? 'Add anime to your library (Watching or Planned) and their new episodes show up here.'
                  : 'None of your anime has an episode on this day. Try another day or "All airing".'
                : 'No anime episode comes out on this day.'
            }
          />
        )
      }
    />
  );
}

function SlotRow({ slot, entry, now }: { slot: AiringSlot; entry: LibraryEntry | undefined; now: number }) {
  useScheme();
  const out = slot.airingAt * 1000 <= now;
  const watched = !!entry?.readChapters.includes(`ep-${slot.episode}`);
  return (
    <Pressable onPress={() => openTitle(slot.animeId)} style={({ pressed }) => [styles.row, pressed && { opacity: 0.8 }]}>
      <View style={styles.timeBox}>
        <Text style={[styles.time, out && { color: colors.textMuted }]}>{clockTime(slot.airingAt)}</Text>
        <Text style={[styles.until, out && { color: colors.success }]}>{out ? 'Out' : countdown(slot.airingAt, now)}</Text>
      </View>
      <Image source={slot.coverUrl || undefined} style={styles.cover} contentFit="cover" recyclingKey={slot.animeId} />
      <View style={{ flex: 1 }}>
        <Text style={styles.title} numberOfLines={2}>{slot.title}</Text>
        <Text style={styles.meta}>
          Episode {slot.episode}
          {slot.episodes ? ` of ${slot.episodes}` : ''}
          {slot.episodes && slot.episode === slot.episodes ? ' · Final' : ''}
        </Text>
        {entry?.status ? (
          <View style={styles.statusRow}>
            <View style={[styles.dot, { backgroundColor: statusColors[entry.status] }]} />
            <Text style={styles.statusText}>{watched ? 'Watched' : 'In your library'}</Text>
          </View>
        ) : null}
      </View>
      {watched ? <Ionicons name="checkmark-circle" size={22} color={colors.success} /> : <Ionicons name="chevron-forward" size={18} color={colors.textDim} />}
    </Pressable>
  );
}

function addDays(startMs: number, days: number): number {
  const d = new Date(startMs);
  d.setDate(d.getDate() + days);
  return d.getTime();
}

const newLabel = (e: LibraryEntry) => `+${e.newChapters} new · ${e.latestChapterLabel ?? ''}`;

const styles = themedStyles(() => StyleSheet.create({
  weekRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.lg, marginTop: spacing.lg },
  weekTitle: { color: colors.text, fontSize: 17, fontWeight: '800' },
  weekSub: { color: colors.textMuted, fontSize: 12, marginTop: 2 },
  days: { paddingHorizontal: spacing.lg, paddingVertical: spacing.md, gap: spacing.sm },
  day: {
    width: 50,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  dayActive: { backgroundColor: colors.accentStrong, borderColor: colors.accentStrong },
  dayToday: { borderColor: colors.accent },
  dayName: { color: colors.textMuted, fontSize: 12, fontWeight: '700' },
  dayDate: { color: colors.text, fontSize: 17, fontWeight: '800', marginTop: 2 },
  dayCount: { color: colors.textDim, fontSize: 11, fontWeight: '700', marginTop: 2 },
  dayTextActive: { color: '#fff' },
  scopeRow: { flexDirection: 'row', paddingHorizontal: spacing.lg },
  dayHeading: { color: colors.text, fontSize: 16, fontWeight: '800', paddingHorizontal: spacing.lg, marginTop: spacing.lg, marginBottom: spacing.sm },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  timeBox: { width: 58, alignItems: 'flex-start' },
  time: { color: colors.text, fontSize: 15, fontWeight: '800' },
  until: { color: colors.accent, fontSize: 11, fontWeight: '700', marginTop: 2 },
  cover: { width: 46, height: 66, borderRadius: radius.sm, backgroundColor: colors.surfaceAlt },
  title: { color: colors.text, fontSize: 14, fontWeight: '700' },
  meta: { color: colors.textMuted, fontSize: 12, marginTop: 3 },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 3 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  statusText: { color: colors.textMuted, fontSize: 11, fontWeight: '600' },
}));
