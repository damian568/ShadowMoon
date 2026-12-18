/**
 * One anime: when it came out and when it ends, when the next episode airs, where to watch it officially, your list
 * (Watching / Planned / Completed / Dropped), the episodes you watched, where you stopped in an episode, and the days
 * you started and finished it. The data comes from AniList (src/providers/anilistAnime.ts).
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import * as Linking from 'expo-linking';
import { Stack, useLocalSearchParams } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DaySheet, MenuSheet, ResumeSheet, type MenuAction } from '../../components/anime/EditSheets';
import { Button, Chip, ErrorView, Loading, ProgressBar, SourceIcon } from '../../components/ui';
import { useAsync } from '../../hooks/useAsync';
import { getAnimeDetails, type AnimeDetails, type SourceManga, type StreamLink } from '../../providers/anilistAnime';
import type { Chapter } from '../../providers/types';
import { useScheme } from '../../store/appearance';
import { progressOf, toLite, useEntry, useLibrary, type LibraryEntry, type MangaLite, type ReadingStatus } from '../../store/library';
import { animeStatusLabels, colors, radius, spacing, statusColors, statusLabels, themedStyles, typeColors } from '../../theme';
import { clockOfSeconds, countdown, dayAndTime, dayText, fuzzyDateText } from '../../utils/animeTime';
import { shortDate } from '../../utils/time';
import { mangaInLibrary, saveSourceManga } from '../../utils/sourceManga';
import { openTitle, showTitleActions } from '../../utils/titleActions';

const STATUS_BUTTONS: { key: ReadingStatus; icon: React.ComponentProps<typeof Ionicons>['name'] }[] = [
  { key: 'reading', icon: 'play-circle' },
  { key: 'later', icon: 'bookmark' },
  { key: 'completed', icon: 'checkmark-done' },
  { key: 'dropped', icon: 'close-circle' },
];

const AIRING: Record<string, { label: string; color: () => string }> = {
  RELEASING: { label: 'Airing', color: () => colors.success },
  FINISHED: { label: 'Finished', color: () => colors.textMuted },
  NOT_YET_RELEASED: { label: 'Not released yet', color: () => colors.warning },
  CANCELLED: { label: 'Cancelled', color: () => colors.danger },
  HIATUS: { label: 'On break', color: () => colors.warning },
};

const FORMATS: Record<string, string> = { TV: 'TV', TV_SHORT: 'TV short', MOVIE: 'Movie', SPECIAL: 'Special', OVA: 'OVA', ONA: 'ONA', MUSIC: 'Music' };

const tap = () => Haptics.selectionAsync().catch(() => {});
const episodeNumber = (key: string) => Number(key.replace(/^ep-/, ''));

/** Open an official streaming page: in its own app when one is installed (universal links), else in the browser. */
function openStream(url: string) {
  Linking.openURL(url).catch(() => WebBrowser.openBrowserAsync(url).catch(() => {}));
}

export default function AnimeScreen() {
  useScheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const lib = useLibrary();
  const entry = useEntry(id);
  const [descending, setDescending] = useState(false);
  const [menu, setMenu] = useState<{ title: string; actions: MenuAction[] } | null>(null);
  const [daySheet, setDaySheet] = useState<'started' | 'finished' | null>(null);
  /** The where-I-stopped sheet is open, starting on this episode (null: the saved one or the next to watch). */
  const [resumeFrom, setResumeFrom] = useState<{ key: string | null } | null>(null);
  // Countdowns ("in 2d 4h") move on by themselves.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);

  const q = useAsync<AnimeDetails>((force) => getAnimeDetails(id, force), [id], `Anime page (AniList, ${id})`);
  const d = q.data;
  const lite: MangaLite | undefined = d ? toLite(d.manga) : entry;

  // Keep the library's episode count and "new" badge in step with what was just loaded.
  useEffect(() => {
    if (!d || !entry) return;
    const planned = toLite(d.manga).episodes;
    if (
      !entry.syncedAt ||
      entry.totalChapters !== d.episodes.length ||
      entry.newChapters > 0 ||
      entry.episodes !== planned ||
      (entry.latestUploadedChapter ?? null) !== (d.manga.latestUploadedChapter ?? null)
    ) {
      lib.syncChapters({ ...toLite(d.manga), latestUploadedChapter: d.manga.latestUploadedChapter }, d.episodes);
    }
  }, [d, entry, lib]);

  const watched = useMemo(() => new Set(entry?.readChapters ?? []), [entry?.readChapters]);
  const progress = progressOf(entry);
  const listData = useMemo(() => (d ? (descending ? [...d.episodes].reverse() : d.episodes) : []), [d, descending]);
  const resume = entry?.resume?.key ? entry.resume : null;

  /** Watch an episode (or the anime) on an official site: one site opens at once, several are offered to choose from. */
  const watch = useCallback(
    (episode?: Chapter) => {
      if (!d || !lite) return;
      const links: StreamLink[] = episode?.externalUrl
        ? [{ site: siteOfUrl(episode.externalUrl, d.streams), url: episode.externalUrl, color: null, icon: null, language: null }]
        : d.streams;
      const go = (url: string) => {
        if (episode) lib.openChapter(lite, episode); // it is where you are now
        openStream(url);
      };
      if (links.length === 0) {
        Alert.alert('No official stream listed', 'AniList does not list where to watch this anime yet. You can still track your episodes here.', [
          { text: 'Open on AniList', onPress: () => d.raw.siteUrl && WebBrowser.openBrowserAsync(d.raw.siteUrl) },
          { text: 'OK', style: 'cancel' },
        ]);
        return;
      }
      if (links.length === 1) return go(links[0].url);
      setMenu({
        title: episode ? `Watch episode ${episode.chapter} on…` : 'Watch on…',
        actions: links.map((l) => ({ label: l.language ? `${l.site} (${l.language})` : l.site, icon: 'play-circle-outline', run: () => go(l.url) })),
      });
    },
    [d, lite, lib],
  );

  // The manga the anime is based on: saved to the manga library's For later list when the anime is Completed.
  const [saving, setSaving] = useState(false);
  const [saveNote, setSaveNote] = useState<string | null>(null);
  const saveSource = useCallback(
    async (source: SourceManga, auto: boolean) => {
      setSaving(true);
      setSaveNote(null);
      try {
        const r = await saveSourceManga(source, { entries: lib.state.entries, settings: lib.state.settings, setStatus: lib.setStatus });
        if (r.status === 'saved') setSaveNote(`Saved to For later in your manga library (${r.match.providerName}).`);
        else if (r.status === 'notFound') setSaveNote(auto ? null : `None of your manga sources has "${source.title}".`);
      } finally {
        setSaving(false);
      }
    },
    [lib.state.entries, lib.state.settings, lib.setStatus],
  );
  // Only a change to Completed counts: opening an anime that was Completed before does nothing.
  const lastStatus = useRef(entry?.status ?? null);
  useEffect(() => {
    const before = lastStatus.current;
    lastStatus.current = entry?.status ?? null;
    if (entry?.status === 'completed' && before !== 'completed' && d?.sourceManga && lib.state.settings.saveSourceManga) {
      void saveSource(d.sourceManga, true);
    }
  }, [entry?.status, d?.sourceManga, lib.state.settings.saveSourceManga, saveSource]);

  const setWatched = useCallback((keys: string[], value: boolean) => lite && lib.setRead(lite, keys, value), [lite, lib]);

  // Ticking an episode also ticks every one before it ("I watched up to episode 7"); unticking changes only that one.
  const toggleWatched = useCallback(
    (c: Chapter) => {
      if (!lite || !d) return;
      tap();
      if (watched.has(c.key)) setWatched([c.key], false);
      else setWatched(d.episodes.filter((e) => episodeNumber(e.key) <= episodeNumber(c.key)).map((e) => e.key), true);
    },
    [lite, d, watched, setWatched],
  );

  const episodeMenu = useCallback(
    (c: Chapter) => {
      if (!d || !lite) return;
      const isWatched = watched.has(c.key);
      const upTo = d.episodes.filter((e) => episodeNumber(e.key) <= episodeNumber(c.key)).map((e) => e.key);
      setMenu({
        title: `Episode ${c.chapter}${c.title ? ` · ${c.title}` : ''}`,
        actions: [
          { label: 'Watch', icon: 'play-circle-outline', run: () => watch(c) },
          { label: 'Save where I stopped…', icon: 'pause-circle-outline', run: () => setResumeFrom({ key: c.key }) },
          { label: isWatched ? 'Mark as not watched' : 'Mark as watched', icon: isWatched ? 'ellipse-outline' : 'checkmark-circle-outline', run: () => setWatched([c.key], !isWatched) },
          { label: 'Watched up to here', icon: 'checkmark-done-outline', run: () => setWatched(upTo, true) },
          { label: 'Not watched from here back', icon: 'refresh-outline', run: () => setWatched(upTo, false) },
        ],
      });
    },
    [d, lite, watched, watch, setWatched],
  );

  const setStatus = (status: ReadingStatus) => {
    if (!lite || !d) return;
    tap();
    const next = entry?.status === status ? null : status;
    lib.setStatus(lite, next);
    const notWatched = d.episodes.filter((e) => !watched.has(e.key));
    if (next === 'completed' && notWatched.length > 0) {
      Alert.alert('Mark every episode as watched?', `${d.episodes.length} episodes have aired.`, [
        { text: 'Not now', style: 'cancel' },
        { text: 'Mark all watched', onPress: () => setWatched(d.episodes.map((e) => e.key), true) },
      ]);
    }
  };

  if (q.loading && !d) return <Loading label="Opening…" />;
  if (q.error && !d) return <ErrorView message={q.error} onRetry={q.reload} />;
  if (!d || !lite) return null;

  const raw = d.raw;
  const airing = AIRING[raw.status ?? ''] ?? { label: raw.status ?? 'Unknown', color: () => colors.textMuted };
  const next = d.upcoming[0];
  const target = continueTarget(d.episodes, entry, watched);

  const header = (
    <View>
      <View style={[styles.backdrop, { height: 260 + insets.top }]}>
        <Image source={raw.bannerImage || d.manga.coverUrlLarge || undefined} style={StyleSheet.absoluteFill} contentFit="cover" blurRadius={raw.bannerImage ? 6 : 28} />
        <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.scrim }]} />
        <View style={styles.backdropFade} />
      </View>

      <View style={[styles.top, { paddingTop: insets.top + 56 }]}>
        <Image source={d.manga.coverUrlLarge || undefined} style={styles.cover} contentFit="cover" transition={200} />
        <View style={{ flex: 1, justifyContent: 'flex-end' }}>
          <View style={styles.pills}>
            <Pill label={FORMATS[raw.format ?? ''] ?? 'Anime'} color={typeColors.anime} />
            <Pill label={airing.label} color={airing.color()} />
          </View>
          <Pressable onLongPress={() => showTitleActions(d.manga.title)}>
            <Text style={styles.title} numberOfLines={4}>{d.manga.title}</Text>
          </Pressable>
          {d.manga.authors.length > 0 && <Text style={styles.sub} numberOfLines={1}>{d.manga.authors.join(', ')}</Text>}
          <View style={styles.metaRow}>
            {raw.averageScore ? (
              <Pressable onPress={() => raw.siteUrl && WebBrowser.openBrowserAsync(raw.siteUrl)} hitSlop={8}>
                <Meta icon="stats-chart" text={`AniList ${raw.averageScore}%`} color={colors.accent} />
              </Pressable>
            ) : null}
            {raw.season && raw.seasonYear ? <Meta icon="leaf-outline" text={`${capitalize(raw.season)} ${raw.seasonYear}`} /> : null}
          </View>
        </View>
      </View>

      {/* Your list */}
      <View style={styles.actions}>
        <Pressable
          onPress={() => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
            lib.toggleFavorite(lite);
          }}
          style={[styles.favBtn, entry?.favorite && { backgroundColor: colors.favorite, borderColor: colors.favorite }]}
          accessibilityLabel={entry?.favorite ? 'Remove from favourites' : 'Add to favourites'}
        >
          <Ionicons name={entry?.favorite ? 'heart' : 'heart-outline'} size={22} color={entry?.favorite ? '#fff' : colors.favorite} />
        </Pressable>
        {STATUS_BUTTONS.map((b) => {
          const active = entry?.status === b.key;
          return (
            <Pressable
              key={b.key}
              onPress={() => setStatus(b.key)}
              style={[styles.statusBtn, active && { backgroundColor: statusColors[b.key], borderColor: statusColors[b.key] }]}
            >
              <Ionicons name={b.icon} size={18} color={active ? colors.bg : statusColors[b.key]} />
              <Text style={[styles.statusText, active && { color: colors.bg }]} numberOfLines={1}>{animeStatusLabels[b.key]}</Text>
            </Pressable>
          );
        })}
      </View>

      {/* Progress and where you stopped */}
      <View style={styles.card}>
        <View style={{ flexDirection: 'row', alignItems: 'baseline' }}>
          <Text style={styles.percent}>{progress.percent}%</Text>
          <Text style={styles.progressLabel}>
            {'  '}watched · {progress.read} of {progress.total || '?'} episodes
          </Text>
        </View>
        <ProgressBar percent={progress.percent} height={8} style={{ marginTop: spacing.sm }} color={entry?.status ? statusColors[entry.status] : colors.accent} />

        <Pressable onPress={() => d.episodes.length > 0 && setResumeFrom({ key: null })} style={styles.resumeRow}>
          <Ionicons name="pause-circle" size={20} color={resume ? colors.accent : colors.textDim} />
          <Text style={[styles.resumeText, !resume && { color: colors.textMuted }]}>
            {resume ? `Stopped at episode ${episodeNumber(resume.key!)} · ${clockOfSeconds(resume.seconds)}` : 'Save where you stopped in an episode'}
          </Text>
          {d.episodes.length > 0 ? <Ionicons name="create-outline" size={18} color={colors.accent} /> : null}
        </Pressable>

        {target ? (
          <Button
            label={target.label}
            icon="play"
            onPress={() => watch(target.episode)}
            style={{ marginTop: spacing.md }}
          />
        ) : next ? (
          <Text style={styles.note}>Episode {next.episode} comes out {dayAndTime(next.airingAt)} ({countdown(next.airingAt, now)}).</Text>
        ) : null}
      </View>

      {/* Airing */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Airing</Text>
        <InfoRow icon="calendar-outline" label="Released" value={fuzzyDateText(raw.startDate) ?? (raw.status === 'NOT_YET_RELEASED' ? 'Not announced yet' : 'Unknown')} />
        <InfoRow
          icon="flag-outline"
          label="Finished"
          value={
            fuzzyDateText(raw.endDate) ??
            (raw.status === 'RELEASING' ? 'Still airing' : raw.status === 'NOT_YET_RELEASED' ? 'Not released yet' : 'Unknown')
          }
        />
        <InfoRow
          icon="film-outline"
          label="Episodes"
          value={`${raw.episodes ?? '?'}${raw.duration ? ` × ${raw.duration} min` : ''}${raw.status === 'RELEASING' ? ` · ${d.episodes.length} out so far` : ''}`}
        />
        {next ? (
          <>
            <InfoRow icon="time-outline" label="Next" value={`Episode ${next.episode} · ${dayAndTime(next.airingAt)}`} highlight={countdown(next.airingAt, now)} />
            {d.upcoming.slice(1, 4).map((u) => (
              <InfoRow key={u.episode} icon="ellipse-outline" label="" value={`Episode ${u.episode} · ${dayAndTime(u.airingAt)} · ${shortDate(new Date(u.airingAt * 1000).toISOString())}`} />
            ))}
          </>
        ) : null}
      </View>

      {/* Your days */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>My dates</Text>
        <DateRow icon="play-outline" label="Started watching" day={entry?.startedOn} onPress={() => setDaySheet('started')} />
        <DateRow icon="checkmark-done-outline" label="Finished watching" day={entry?.finishedOn} onPress={() => setDaySheet('finished')} />
        <Text style={styles.hint}>Filled in by themselves when you start an anime and when it is Completed. Tap one to change it.</Text>
      </View>

      {/* Where to watch */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Watch officially</Text>
        {d.streams.length > 0 ? (
          <View style={styles.chipWrap}>
            {d.streams.map((s) => (
              <Chip
                key={s.url}
                label={s.language ? `${s.site} (${s.language})` : s.site}
                leading={<SourceIcon name={s.site} iconUrl={s.icon ?? undefined} />}
                icon="open-outline"
                color={colors.moon}
                onPress={() => openStream(s.url)}
              />
            ))}
          </View>
        ) : (
          <Text style={styles.note}>AniList does not list an official stream for this anime yet.</Text>
        )}
        {raw.siteUrl ? (
          <Pressable onPress={() => WebBrowser.openBrowserAsync(raw.siteUrl!)} style={{ marginTop: spacing.sm }} hitSlop={6}>
            <Text style={styles.link}>Open on AniList</Text>
          </Pressable>
        ) : null}
      </View>

      {d.sourceManga ? (
        <SourceCard
          source={d.sourceManga}
          inLibrary={mangaInLibrary(lib.state.entries, d.sourceManga.names)}
          saving={saving}
          note={saveNote}
          onSave={() => saveSource(d.sourceManga!, false)}
        />
      ) : null}

      {d.manga.description ? <Description text={d.manga.description} /> : null}

      {d.manga.tags.length > 0 && (
        <View style={styles.tags}>
          {d.manga.tags.map((t) => (
            <View key={t} style={styles.tag}>
              <Text style={styles.tagText}>{t}</Text>
            </View>
          ))}
        </View>
      )}

      <View style={styles.listHeader}>
        <Text style={styles.listCount}>{d.episodes.length} {d.episodes.length === 1 ? 'Episode' : 'Episodes'}</Text>
        <Pressable onPress={() => setDescending((x) => !x)} hitSlop={8} style={styles.sortBtn}>
          <Ionicons name={descending ? 'arrow-down' : 'arrow-up'} size={16} color={colors.accent} />
          <Text style={styles.sortText}>{descending ? 'Newest' : 'Oldest'}</Text>
        </Pressable>
        {d.episodes.length > 0 && (
          <Pressable
            hitSlop={8}
            style={styles.sortBtn}
            onPress={() => setWatched(d.episodes.map((e) => e.key), !d.episodes.every((e) => watched.has(e.key)))}
          >
            <Ionicons name="checkmark-done" size={16} color={colors.accent} />
            <Text style={styles.sortText}>{d.episodes.every((e) => watched.has(e.key)) ? 'Unwatch all' : 'Watched all'}</Text>
          </Pressable>
        )}
      </View>
    </View>
  );

  return (
    <>
      <Stack.Screen options={{ title: '' }} />
      <FlatList
        style={{ flex: 1, backgroundColor: colors.bg }}
        data={listData}
        keyExtractor={(c) => c.key}
        ListHeaderComponent={header}
        renderItem={({ item }) => (
          <EpisodeRow
            episode={item}
            watched={watched.has(item.key)}
            stoppedAt={resume?.key === item.key ? resume.seconds : null}
            onPress={episodeMenu}
            onToggle={toggleWatched}
          />
        )}
        ListEmptyComponent={
          <Text style={styles.empty}>
            {next ? `No episodes yet. Episode ${next.episode} comes out ${dayAndTime(next.airingAt)}.` : 'No episodes yet.'}
          </Text>
        }
        contentContainerStyle={{ paddingBottom: insets.bottom + spacing.xl }}
        refreshControl={<RefreshControl refreshing={q.refreshing} onRefresh={q.refresh} tintColor={colors.accent} />}
        initialNumToRender={20}
        windowSize={11}
      />

      <MenuSheet menu={menu} onClose={() => setMenu(null)} />
      {daySheet && (
        <DaySheet
          key={daySheet}
          visible
          title={daySheet === 'started' ? 'Started watching' : 'Finished watching'}
          value={daySheet === 'started' ? entry?.startedOn : entry?.finishedOn}
          onClose={() => setDaySheet(null)}
          onSave={(day) => {
            lib.setWatchDates(
              lite,
              daySheet === 'started' ? day : (entry?.startedOn ?? null),
              daySheet === 'finished' ? day : (entry?.finishedOn ?? null),
            );
            setDaySheet(null);
          }}
        />
      )}
      {resumeFrom && (
        <ResumeSheet
          visible
          episodes={d.episodes.map((e) => episodeNumber(e.key))}
          startKey={resumeFrom.key ?? resume?.key ?? target?.episode.key ?? null}
          // The saved time only when the sheet opens on the episode it belongs to.
          startSeconds={resume && (resumeFrom.key ?? resume.key) === resume.key ? resume.seconds : 0}
          durationMinutes={raw.duration ?? null}
          onClose={() => setResumeFrom(null)}
          onClear={() => {
            lib.setResume(lite, null, 0);
            setResumeFrom(null);
          }}
          onSave={(key, seconds) => {
            lib.setResume(lite, key, seconds);
            setResumeFrom(null);
          }}
        />
      )}
    </>
  );
}

/** Which episode the big button plays: the one you stopped in, else the first one not watched, else the first again. */
function continueTarget(episodes: Chapter[], entry: LibraryEntry | undefined, watched: Set<string>): { episode: Chapter; label: string } | null {
  if (episodes.length === 0) return null;
  const resumeKey = entry?.resume?.key;
  const stopped = resumeKey ? episodes.find((e) => e.key === resumeKey) : undefined;
  if (stopped) return { episode: stopped, label: `Continue · Episode ${stopped.chapter} at ${clockOfSeconds(entry!.resume!.seconds)}` };
  const firstNew = episodes.find((e) => !watched.has(e.key));
  if (firstNew) return { episode: firstNew, label: `${watched.size > 0 ? 'Watch next' : 'Start watching'} · Episode ${firstNew.chapter}` };
  return { episode: episodes[0], label: 'Watch again · Episode 1' };
}

/** The name of the streaming site an episode link belongs to. */
function siteOfUrl(url: string, streams: StreamLink[]): string {
  try {
    const host = new URL(url).hostname.replace(/^www\./, '');
    const known = streams.find((s) => {
      try {
        return new URL(s.url).hostname.replace(/^www\./, '') === host;
      } catch {
        return false;
      }
    });
    return known?.site ?? host;
  } catch {
    return 'the official site';
  }
}

const EpisodeRow = memo(function EpisodeRow({ episode, watched, stoppedAt, onPress, onToggle }: {
  episode: Chapter;
  watched: boolean;
  stoppedAt: number | null;
  onPress: (c: Chapter) => void;
  onToggle: (c: Chapter) => void;
}) {
  useScheme();
  const sub = [episode.title, episode.readableAt ? shortDate(episode.readableAt) : null].filter(Boolean).join(' · ');
  return (
    <Pressable onPress={() => onPress(episode)} style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.surface }]}>
      <View style={{ flex: 1 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          {stoppedAt !== null && <View style={styles.currentDot} />}
          <Text style={[styles.rowTitle, watched && styles.rowWatched]} numberOfLines={1}>Episode {episode.chapter}</Text>
          {stoppedAt !== null && (
            <View style={styles.stoppedPill}>
              <Ionicons name="pause" size={10} color={colors.accent} />
              <Text style={styles.stoppedText}>{clockOfSeconds(stoppedAt)}</Text>
            </View>
          )}
          {episode.externalUrl ? <Ionicons name="play-circle-outline" size={14} color={colors.textMuted} /> : null}
        </View>
        {sub ? <Text style={[styles.rowSub, watched && { color: colors.textDim }]} numberOfLines={1}>{sub}</Text> : null}
      </View>
      <Pressable onPress={() => onToggle(episode)} hitSlop={12} style={{ paddingLeft: spacing.md }} accessibilityLabel={watched ? 'Mark as not watched' : 'Mark as watched'}>
        <Ionicons name={watched ? 'checkmark-circle' : 'ellipse-outline'} size={24} color={watched ? colors.success : colors.textDim} />
      </Pressable>
    </Pressable>
  );
});

/** "Based on": the manga the anime is made from, and whether it is in your manga library. */
function SourceCard({ source, inLibrary, saving, note, onSave }: {
  source: SourceManga;
  inLibrary: LibraryEntry | undefined;
  saving: boolean;
  note: string | null;
  onSave: () => void;
}) {
  useScheme();
  const list = inLibrary?.status ? statusLabels[inLibrary.status] : inLibrary?.favorite ? 'Favourites' : null;
  return (
    <View style={styles.card}>
      <Text style={styles.cardTitle}>Based on the {source.kindLabel.toLowerCase()}</Text>
      <Pressable
        onPress={() => (inLibrary ? openTitle(inLibrary.id) : undefined)}
        disabled={!inLibrary}
        style={({ pressed }) => [styles.sourceRow, pressed && { opacity: 0.7 }]}
      >
        <Image source={inLibrary?.coverUrl || source.coverUrl || undefined} style={styles.sourceCover} contentFit="cover" />
        <View style={{ flex: 1 }}>
          <Text style={styles.sourceTitle} numberOfLines={2}>{source.title}</Text>
          <Text style={styles.sourceSub}>
            {inLibrary ? `In your manga library · ${list}` : 'Not in your manga library yet'}
          </Text>
        </View>
        {inLibrary ? <Ionicons name="chevron-forward" size={18} color={colors.textDim} /> : null}
      </Pressable>
      {!inLibrary &&
        (saving ? (
          <ActivityIndicator color={colors.accent} style={{ marginTop: spacing.md }} />
        ) : (
          <Button label="Save to read later" icon="bookmark-outline" variant="secondary" onPress={onSave} style={{ marginTop: spacing.md }} />
        ))}
      {note ? <Text style={styles.note}>{note}</Text> : null}
      <Text style={styles.hint}>When you mark this anime Completed, the {source.kindLabel.toLowerCase()} is saved to For later by itself (Settings → Watching).</Text>
    </View>
  );
}

function InfoRow({ icon, label, value, highlight }: { icon: React.ComponentProps<typeof Ionicons>['name']; label: string; value: string; highlight?: string }) {
  useScheme();
  return (
    <View style={styles.infoRow}>
      <Ionicons name={icon} size={16} color={colors.accent} />
      {label ? <Text style={styles.infoLabel}>{label}</Text> : null}
      <Text style={styles.infoValue}>{value}</Text>
      {highlight ? <Text style={styles.infoHighlight}>{highlight}</Text> : null}
    </View>
  );
}

function DateRow({ icon, label, day, onPress }: { icon: React.ComponentProps<typeof Ionicons>['name']; label: string; day: string | undefined; onPress: () => void }) {
  useScheme();
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.infoRow, pressed && { opacity: 0.6 }]}>
      <Ionicons name={icon} size={16} color={colors.accent} />
      <Text style={styles.infoLabel}>{label}</Text>
      <Text style={[styles.infoValue, !day && { color: colors.textDim }]}>{dayText(day) ?? '—'}</Text>
      <Ionicons name="create-outline" size={16} color={colors.accent} />
    </Pressable>
  );
}

function Description({ text }: { text: string }) {
  useScheme();
  const [open, setOpen] = useState(false);
  return (
    <Pressable onPress={() => setOpen((o) => !o)} style={{ paddingHorizontal: spacing.lg, marginTop: spacing.lg }}>
      <Text style={styles.description} numberOfLines={open ? undefined : 4}>{text}</Text>
      <Text style={styles.link}>{open ? 'Show less' : 'Show more'}</Text>
    </Pressable>
  );
}

function Pill({ label, color }: { label: string; color: string }) {
  useScheme();
  return (
    <View style={[styles.pill, { borderColor: color }]}>
      <Text style={[styles.pillText, { color }]}>{label}</Text>
    </View>
  );
}

function Meta({ icon, text, color = colors.textMuted }: { icon: React.ComponentProps<typeof Ionicons>['name']; text: string; color?: string }) {
  useScheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
      <Ionicons name={icon} size={13} color={color} />
      <Text style={{ color: colors.textMuted, fontSize: 13, fontWeight: '600' }}>{text}</Text>
    </View>
  );
}

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();

const styles = themedStyles(() => StyleSheet.create({
  backdrop: { position: 'absolute', top: 0, left: 0, right: 0, overflow: 'hidden' },
  backdropFade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 90, backgroundColor: colors.bg, opacity: 0.85 },
  top: { flexDirection: 'row', gap: spacing.lg, paddingHorizontal: spacing.lg },
  cover: { width: 120, height: 180, borderRadius: radius.md, backgroundColor: colors.surfaceAlt, borderWidth: 1, borderColor: colors.border },
  pills: { flexDirection: 'row', gap: 6, flexWrap: 'wrap', marginBottom: 6 },
  pill: { borderWidth: 1, borderRadius: radius.pill, paddingHorizontal: 8, paddingVertical: 2 },
  pillText: { fontSize: 11, fontWeight: '800' },
  title: { color: colors.text, fontSize: 22, fontWeight: '800', lineHeight: 27 },
  sub: { color: colors.textMuted, fontSize: 13, marginTop: 4 },
  metaRow: { flexDirection: 'row', gap: spacing.md, marginTop: spacing.sm, flexWrap: 'wrap' },
  actions: { flexDirection: 'row', gap: 6, paddingHorizontal: spacing.lg, marginTop: spacing.lg },
  favBtn: {
    width: 52,
    height: 56,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusBtn: {
    flex: 1,
    height: 56,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    paddingHorizontal: 2,
  },
  statusText: { color: colors.text, fontWeight: '700', fontSize: 11 },
  card: {
    marginHorizontal: spacing.lg,
    marginTop: spacing.md,
    padding: spacing.lg,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
  },
  cardTitle: { color: colors.text, fontSize: 16, fontWeight: '800', marginBottom: spacing.sm },
  percent: { color: colors.text, fontSize: 28, fontWeight: '900' },
  progressLabel: { color: colors.textMuted, fontSize: 14 },
  resumeRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.md },
  resumeText: { color: colors.text, fontSize: 14, fontWeight: '600', flex: 1 },
  note: { color: colors.textMuted, fontSize: 13, marginTop: spacing.sm, lineHeight: 18 },
  hint: { color: colors.textDim, fontSize: 12, marginTop: spacing.sm, lineHeight: 16 },
  link: { color: colors.accent, fontWeight: '700', fontSize: 13, marginTop: 4 },
  infoRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: 6 },
  infoLabel: { color: colors.textMuted, fontSize: 13, fontWeight: '600', width: 118 },
  infoValue: { color: colors.text, fontSize: 13, fontWeight: '600', flex: 1 },
  infoHighlight: { color: colors.accent, fontSize: 12, fontWeight: '800' },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', rowGap: spacing.sm },
  sourceRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  sourceCover: { width: 46, height: 66, borderRadius: radius.sm, backgroundColor: colors.surfaceAlt },
  sourceTitle: { color: colors.text, fontSize: 15, fontWeight: '700' },
  sourceSub: { color: colors.textMuted, fontSize: 12, marginTop: 3 },
  description: { color: colors.textMuted, fontSize: 14, lineHeight: 21 },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingHorizontal: spacing.lg, marginTop: spacing.md },
  tag: { backgroundColor: colors.surfaceAlt, borderRadius: radius.sm, paddingHorizontal: 8, paddingVertical: 4 },
  tagText: { color: colors.textMuted, fontSize: 12, fontWeight: '600' },
  listHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg, paddingHorizontal: spacing.lg, marginTop: spacing.xl, marginBottom: spacing.sm },
  listCount: { color: colors.text, fontSize: 18, fontWeight: '800', flex: 1 },
  sortBtn: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  sortText: { color: colors.accent, fontWeight: '700', fontSize: 13 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  rowTitle: { color: colors.text, fontSize: 15, fontWeight: '600', flexShrink: 1 },
  rowWatched: { color: colors.textDim },
  rowSub: { color: colors.textMuted, fontSize: 12, marginTop: 3 },
  currentDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.accent },
  stoppedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    borderWidth: 1,
    borderColor: colors.accent,
    borderRadius: radius.pill,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  stoppedText: { color: colors.accent, fontSize: 10, fontWeight: '800' },
  empty: { color: colors.textMuted, textAlign: 'center', padding: spacing.xl },
}));
