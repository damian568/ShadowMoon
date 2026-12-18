import { isAnimeId, shortProgressLabel, type Chapter, type ContentKind, type Manga } from '../providers/types';
import type { Scheme } from '../theme';
import { mergeLibrary, mergeLogs, readKeys, readLogOf, type SyncedEntry } from '../sync/merge';
import { chaptersAfterLastRead } from '../utils/newChapters';
import { SYNCED_SETTING_KEYS, mergeSettings, stampChanged, type RemoteSettings, type SettingsTimes } from '../sync/settingsSync';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** For anime the same lists are shown as Watching, Completed and Planned; 'dropped' is used by anime only. */
export type ReadingStatus = 'reading' | 'completed' | 'later' | 'dropped';
export type ReaderMode = 'auto' | 'vertical' | 'paged';

/** Minimal manga info we keep on the device so the library works offline. */
export type MangaLite = Pick<Manga, 'id' | 'title' | 'coverUrl' | 'type'> & {
  pubStatus?: string;
  /** Anime: how many episodes it will have in all (unknown for long-running series). */
  episodes?: number;
};

/** Anime: where you stopped inside an episode. `key: null` means it was cleared at `at` (so the clear syncs too). */
export interface ResumePoint {
  key: string | null;
  seconds: number;
  at: number;
}

export interface LibraryEntry extends MangaLite {
  favorite: boolean;
  status: ReadingStatus | null;
  /** Chapter keys (see Chapter.key) the user has read. */
  readChapters: string[];
  /** Number of unique chapters available in the chosen language. 0 = unknown yet. */
  totalChapters: number;
  latestChapterLabel?: string;
  latestChapterAt?: string;
  /** MangaDex's latestUploadedChapter id — cheap change detection for updates. */
  latestUploadedChapter?: string | null;
  /** New chapters found by the update checker that the user hasn't looked at yet. */
  newChapters: number;
  lastUpdateFoundAt?: number;
  lastChapterId?: string;
  lastChapterKey?: string;
  lastChapterLabel?: string;
  lastReadAt?: number;
  addedAt: number;
  syncedAt?: number;
  /**
   * Came from the account and has not been compared with its source yet. The next update check does that, and
   * works out new chapters for a finished title even when the account has no saved chapter count for it.
   */
  cloudFresh?: boolean;
  // --- change times used to merge this entry with the cloud copy (see src/sync/merge.ts) ---
  /** chapter key -> +time when read, -time when marked unread. */
  readLog?: Record<string, number>;
  favoriteAt?: number;
  statusAt?: number;
  updatedAt?: number;
  // --- anime ---
  /** How many episodes it will have in all (device-only, refreshed by the update check). */
  episodes?: number;
  /** Where you stopped inside an episode. */
  resume?: ResumePoint;
  /** The day you started watching and the day you finished it ("2026-12-18", your own calendar day). */
  startedOn?: string;
  finishedOn?: string;
  /** When the two dates last changed (decides which copy wins when synced). */
  datesAt?: number;
}

export interface Settings {
  /** What the app is for right now: manga/manhwa (images) or light novels (text). Each has its own library and sources. */
  contentKind: ContentKind;
  /** Which manga source Discover and Search use (see src/providers). */
  provider: string;
  /** Which novel source Discover and Search use while reading light novels. */
  novelProvider: string;
  /** Text size of the novel reader. */
  novelFontSize: number;
  /** Dark or light colours. Saved with the account; only used while signed in and reading light novels (see schemeFor). */
  appearance: Scheme;
  /** When `appearance` was last changed (decides which copy wins when it is synced with the account). */
  appearanceAt?: number;
  /**
   * When each synced setting was last changed (see src/sync/settingsSync.ts). The settings are saved with the account
   * and come back when you sign in again; for each one the more recent change wins.
   */
  settingsAt?: SettingsTimes;
  language: string;
  dataSaver: boolean;
  readerMode: ReaderMode;
  showMature: boolean;
  autoUpdateMinutes: number;
  /** When an anime is Completed, save the manga/manhwa it is based on to the manga library's For later list. */
  saveSourceManga: boolean;
}

export interface State {
  hydrated: boolean;
  entries: Record<string, LibraryEntry>;
  settings: Settings;
  lastUpdateCheck: number | null;
  /** The account whose library is stored on this device, once it has been synced (see 'adoptAccount'). */
  syncedUid?: string | null;
}

/**
 * The colours in use. Always dark, except while someone is signed in and reading Light Novels: then they follow the
 * Appearance setting, which is saved with the account.
 */
export const schemeFor = (s: Pick<Settings, 'contentKind' | 'appearance'>, signedIn: boolean): Scheme =>
  signedIn && s.contentKind === 'novel' ? s.appearance : 'dark';

export const NOVEL_FONT_SIZES = { min: 14, max: 30, default: 18 } as const;

export const DEFAULT_SETTINGS: Settings = {
  contentKind: 'manga',
  provider: 'mangadex',
  novelProvider: 'rinkonovels',
  novelFontSize: NOVEL_FONT_SIZES.default,
  appearance: 'dark',
  language: 'en',
  dataSaver: false,
  readerMode: 'auto',
  showMature: false,
  autoUpdateMinutes: 30,
  saveSourceManga: true,
};


// ---------------------------------------------------------------------------
// Reducer
// ---------------------------------------------------------------------------

export interface UpdateResult {
  id: string;
  meta?: Partial<MangaLite>;
  latestUploadedChapter: string | null;
  totalChapters?: number;
  latestChapterLabel?: string;
  latestChapterAt?: string;
  /** The chapters' keys, oldest first (only for titles whose chapter list was just fetched). */
  chapterKeys?: string[];
}

export type Action =
  | { type: 'hydrate'; payload: Partial<State> }
  | { type: 'toggleFavorite'; manga: MangaLite }
  | { type: 'setStatus'; manga: MangaLite; status: ReadingStatus | null }
  | { type: 'setRead'; manga: MangaLite; keys: string[]; read: boolean }
  | { type: 'openChapter'; manga: MangaLite; chapter: Chapter }
  | { type: 'syncChapters'; manga: MangaLite & { latestUploadedChapter?: string | null }; chapters: Chapter[] }
  | { type: 'clearNew'; id?: string }
  | { type: 'applyUpdates'; results: UpdateResult[]; at: number }
  | { type: 'remove'; id: string }
  | { type: 'switchSource'; from: string; to: MangaLite; now: number }
  | { type: 'settings'; patch: Partial<Settings> }
  | { type: 'adoptAccount'; uid: string }
  | { type: 'mergeRemote'; remote: Record<string, SyncedEntry> }
  | { type: 'mergeAppearance'; appearance: Scheme; at: number }
  | { type: 'mergeSettings'; remote: RemoteSettings | null; now: number }
  | { type: 'setResume'; manga: MangaLite; key: string | null; seconds: number; now: number }
  | { type: 'setWatchDates'; manga: MangaLite; startedOn: string | null; finishedOn: string | null; now: number }
  | { type: 'setSeasonWatched'; manga: MangaLite; keys: string[]; watched: boolean; now: number }
  | { type: 'resetAll' }
  | { type: 'reset' };

function blankEntry(m: MangaLite): LibraryEntry {
  return {
    id: m.id,
    title: m.title,
    coverUrl: m.coverUrl,
    type: m.type,
    pubStatus: m.pubStatus,
    favorite: false,
    status: null,
    readChapters: [],
    totalChapters: 0,
    newChapters: 0,
    addedAt: Date.now(),
  };
}

/** The new status plus its change time (the time only moves when the status really changes). */
function withStatus(e: LibraryEntry, status: ReadingStatus | null, now: number): Pick<LibraryEntry, 'status' | 'statusAt'> {
  return { status, statusAt: status !== e.status ? now : e.statusAt };
}

function withEntry(state: State, m: MangaLite, fn: (e: LibraryEntry) => LibraryEntry): State {
  const prev = state.entries[m.id] ?? blankEntry(m);
  // Refresh basic metadata whenever we touch an entry.
  const merged: LibraryEntry = {
    ...prev,
    title: m.title || prev.title,
    coverUrl: m.coverUrl || prev.coverUrl,
    type: m.type || prev.type,
    pubStatus: m.pubStatus ?? prev.pubStatus,
    episodes: m.episodes ?? prev.episodes,
  };
  return { ...state, entries: { ...state.entries, [m.id]: fn(merged) } };
}

/** Put new settings in place, with what a change of kind or language needs (used for a change made here or one that arrives from the account). */
function applySettings(state: State, settings: Settings): State {
  // Switching between manga and novels: the other library has not been checked for a while, so check it on arrival.
  if (settings.contentKind !== state.settings.contentKind) return { ...state, settings, lastUpdateCheck: null };
  if (settings.language === state.settings.language) return { ...state, settings };
  // Chapter counts differ per language: force a clean re-sync without "new chapter" noise.
  const entries: Record<string, LibraryEntry> = {};
  for (const [id, e] of Object.entries(state.entries)) {
    entries[id] = { ...e, syncedAt: undefined, latestUploadedChapter: undefined, newChapters: 0 };
  }
  return { ...state, settings, entries, lastUpdateCheck: null };
}

/** "2026-12-18": the calendar day of a time, on this phone. */
export function localDay(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * Whether every chapter (episode) is read. For anime this is against the episodes it will have in all, so watching
 * every episode that has aired so far of a running anime does not mark it Completed.
 */
function isFinished(e: LibraryEntry, readCount: number): boolean {
  if (isAnimeId(e.id)) return (e.episodes ?? 0) > 0 && readCount >= e.episodes!;
  return e.totalChapters > 0 && readCount >= e.totalChapters;
}

/** Actions after which the anime start/finish days are filled in (see `stampWatchDates`). */
const DATE_ACTIONS = new Set<Action['type']>(['setStatus', 'setRead', 'openChapter', 'syncChapters', 'applyUpdates', 'setResume']);

/**
 * Anime: the day you started is noted the first time you watch an episode or put it in Watching or Completed, and the
 * day you finished when it becomes Completed. Starting it again (Completed back to Watching) clears the finish day.
 * A day is only filled in when it is empty, so days you set by hand stay.
 */
function stampWatchDates(before: State, after: State, now: number): State {
  let entries: Record<string, LibraryEntry> | null = null;
  for (const [id, e] of Object.entries(after.entries)) {
    const prev = before.entries[id];
    if (e === prev || !isAnimeId(id)) continue;
    let { startedOn, finishedOn } = e;
    const watching = e.status === 'reading' || e.status === 'completed' || e.readChapters.length > 0;
    if (!startedOn && watching) startedOn = localDay(now);
    if (e.status === 'completed' && prev?.status !== 'completed' && !finishedOn) finishedOn = localDay(now);
    if (e.status === 'reading' && prev?.status === 'completed') finishedOn = undefined;
    if (startedOn === e.startedOn && finishedOn === e.finishedOn) continue;
    entries ??= { ...after.entries };
    entries[id] = { ...e, startedOn, finishedOn, datesAt: now };
  }
  return entries ? { ...after, entries } : after;
}

export function reducer(state: State, action: Action): State {
  const next = baseReducer(state, action);
  if (next === state || !DATE_ACTIONS.has(action.type)) return next;
  return stampWatchDates(state, next, 'now' in action ? action.now : action.type === 'applyUpdates' ? action.at : Date.now());
}

function baseReducer(state: State, action: Action): State {
  switch (action.type) {
    case 'hydrate':
      return {
        ...state,
        ...action.payload,
        settings: { ...DEFAULT_SETTINGS, ...(action.payload.settings ?? {}) },
        hydrated: true,
      };

    case 'toggleFavorite': {
      const now = Date.now();
      return withEntry(state, action.manga, (e) => ({ ...e, favorite: !e.favorite, favoriteAt: now, updatedAt: now }));
    }

    case 'setStatus': {
      const now = Date.now();
      return withEntry(state, action.manga, (e) => ({ ...e, ...withStatus(e, action.status, now), updatedAt: now }));
    }

    case 'setRead': {
      const now = Date.now();
      return withEntry(state, action.manga, (e) => {
        const set = new Set(e.readChapters);
        const log = readLogOf(e);
        for (const k of action.keys) {
          if (action.read) set.add(k);
          else set.delete(k);
          log[k] = action.read ? now : -now;
        }
        // Every known chapter read -> the title is Done. Un-reading one moves it back to Reading.
        const finished = isFinished(e, set.size);
        let status = e.status;
        if (action.read) {
          if (finished) status = 'completed';
          else if (status === null || status === 'later' || status === 'dropped') status = 'reading';
        } else if (status === 'completed' && !finished) {
          status = 'reading';
        }
        // Watching the episode you had stopped in finishes it: the saved spot is no longer needed.
        const resume = action.read && e.resume?.key && action.keys.includes(e.resume.key) ? { key: null, seconds: 0, at: now } : e.resume;
        return { ...e, readChapters: [...set], readLog: log, ...withStatus(e, status, now), resume, updatedAt: now };
      });
    }

    case 'openChapter': {
      const now = Date.now();
      return withEntry(state, action.manga, (e) => ({
        ...e,
        ...withStatus(e, e.status === null || e.status === 'later' || e.status === 'dropped' ? 'reading' : e.status, now),
        lastChapterId: action.chapter.id,
        lastChapterKey: action.chapter.key,
        lastChapterLabel: shortProgressLabel(action.chapter, isAnimeId(e.id)),
        lastReadAt: now,
        updatedAt: now,
      }));
    }

    case 'syncChapters': {
      const existing = state.entries[action.manga.id];
      if (!existing) return state; // only track things that are in the library
      const last = action.chapters[action.chapters.length - 1];
      const now = Date.now();
      return withEntry(state, action.manga, (e) => ({
        ...e,
        // Opening a Done title and finding more chapters than before means there is more to read.
        ...withStatus(
          e,
          e.status === 'completed' &&
            !(isAnimeId(e.id) && isFinished(e, e.readChapters.length)) &&
            ((e.totalChapters > 0 && action.chapters.length > e.totalChapters) ||
              // From the account with no saved chapter count: chapters after the last one read are new.
              (!!e.cloudFresh && !e.syncedAt && chaptersAfterLastRead(action.chapters.map((c) => c.key), e.readChapters) > 0))
            ? 'reading'
            : e.status,
          now,
        ),
        cloudFresh: undefined,
        totalChapters: action.chapters.length,
        latestChapterLabel: last ? shortProgressLabel(last, isAnimeId(e.id)) : e.latestChapterLabel,
        latestChapterAt: last?.readableAt ?? e.latestChapterAt,
        latestUploadedChapter:
          action.manga.latestUploadedChapter !== undefined ? action.manga.latestUploadedChapter : e.latestUploadedChapter,
        newChapters: 0,
        syncedAt: Date.now(),
      }));
    }

    case 'clearNew': {
      const entries = { ...state.entries };
      for (const id of action.id ? [action.id] : Object.keys(entries)) {
        if (entries[id]?.newChapters) entries[id] = { ...entries[id], newChapters: 0 };
      }
      return { ...state, entries };
    }

    case 'applyUpdates': {
      const entries = { ...state.entries };
      for (const r of action.results) {
        const e = entries[r.id];
        if (!e) continue;
        const next: LibraryEntry = { ...e, ...(r.meta ?? {}), latestUploadedChapter: r.latestUploadedChapter };
        if (r.totalChapters !== undefined) {
          // How many chapters are new: against the count saved last time. With no saved count (a library that just
          // came from the account) a Done title's new chapters are the ones after the last chapter read.
          let delta = e.syncedAt ? Math.max(0, r.totalChapters - e.totalChapters) : 0;
          if (!e.syncedAt && e.cloudFresh && e.status === 'completed' && r.chapterKeys) {
            delta = chaptersAfterLastRead(r.chapterKeys, e.readChapters);
          }
          next.cloudFresh = undefined; // compared with the source now
          next.totalChapters = r.totalChapters;
          next.latestChapterLabel = r.latestChapterLabel ?? e.latestChapterLabel;
          next.latestChapterAt = r.latestChapterAt ?? e.latestChapterAt;
          next.syncedAt = action.at;
          if (delta > 0) {
            next.newChapters = e.newChapters + delta;
            next.lastUpdateFoundAt = action.at;
            // New chapters appeared, so a Done title has more to read again (an anime: only if not every episode is watched).
            if (e.status === 'completed' && !(isAnimeId(e.id) && isFinished(next, e.readChapters.length))) {
              Object.assign(next, withStatus(e, 'reading', action.at));
            }
          }
        }
        entries[r.id] = next;
      }
      return { ...state, entries, lastUpdateCheck: action.at };
    }

    case 'remove': {
      const e = state.entries[action.id];
      if (!e) return state;
      const now = Date.now();
      return {
        ...state,
        entries: {
          ...state.entries,
          [action.id]: { ...e, favorite: false, favoriteAt: now, ...withStatus(e, null, now), updatedAt: now },
        },
      };
    }

    // A title moves to another source: the same series, found on a different website. What you did with it (favourite,
    // list, every chapter read) goes with it; the old copy leaves the library. If the title is already in the library
    // under the new source, the two are combined.
    // Anime: where you stopped inside an episode (`key: null` clears it). Saving a spot also makes it where you are.
    case 'setResume': {
      const { key, now } = action;
      const episode = key?.replace(/^ep-/, '');
      return withEntry(state, action.manga, (e) => ({
        ...e,
        resume: { key, seconds: key ? Math.max(0, Math.round(action.seconds)) : 0, at: now },
        ...(key && episode
          ? {
              ...withStatus(e, e.status === null || e.status === 'later' || e.status === 'dropped' ? 'reading' : e.status, now),
              lastChapterId: episode,
              lastChapterKey: key,
              lastChapterLabel: `Ep. ${episode}`,
              lastReadAt: now,
            }
          : {}),
        updatedAt: now,
      }));
    }

    // Anime: the start and finish days, set by hand.
    // Anime: a whole season ticked as already watched (or unticked) from the Seasons list. Watched: every episode is
    // marked and it is Completed (Watching while it still airs). Not watched: its episodes and its list are cleared.
    // Your start and finish days are not filled in: you watched it some time before, not today.
    case 'setSeasonWatched': {
      const { now } = action;
      return withEntry(state, action.manga, (e) => {
        const log = readLogOf(e);
        const set = new Set(e.readChapters);
        for (const k of action.keys) {
          log[k] = action.watched ? now : -now;
          if (action.watched) set.add(k);
          else set.delete(k);
        }
        const status: ReadingStatus | null = action.watched ? (isFinished(e, set.size) ? 'completed' : 'reading') : null;
        return {
          ...e,
          readChapters: [...set],
          readLog: log,
          ...withStatus(e, status, now),
          resume: action.watched && e.resume?.key ? { key: null, seconds: 0, at: now } : e.resume,
          updatedAt: now,
        };
      });
    }

    case 'setWatchDates':
      return withEntry(state, action.manga, (e) => ({
        ...e,
        startedOn: action.startedOn ?? undefined,
        finishedOn: action.finishedOn ?? undefined,
        datesAt: action.now,
        updatedAt: action.now,
      }));

    case 'switchSource': {
      const from = state.entries[action.from];
      if (!from || action.from === action.to.id) return state;
      const now = action.now;
      const there = state.entries[action.to.id];
      const log = mergeLogs(readLogOf(from), there ? readLogOf(there) : {});
      const favorite = from.favorite || !!there?.favorite;
      const status = there?.status ?? from.status;
      const newer = (from.lastReadAt ?? 0) > (there?.lastReadAt ?? 0) ? from : there;
      const moved: LibraryEntry = {
        ...(there ?? blankEntry(action.to)),
        title: action.to.title || (there?.title ?? from.title),
        coverUrl: action.to.coverUrl || (there?.coverUrl ?? from.coverUrl),
        type: action.to.type || (there?.type ?? from.type),
        pubStatus: action.to.pubStatus ?? there?.pubStatus,
        favorite,
        favoriteAt: favorite ? now : (there?.favoriteAt ?? from.favoriteAt),
        status,
        statusAt: now,
        readLog: log,
        readChapters: readKeys(log),
        // The chapter ids belong to the old source, so only where you were (the chapter number) is kept.
        lastChapterId: there?.lastChapterId,
        lastChapterKey: newer?.lastChapterKey,
        lastChapterLabel: newer?.lastChapterLabel,
        lastReadAt: newer?.lastReadAt,
        addedAt: Math.min(from.addedAt, there?.addedAt ?? from.addedAt),
        updatedAt: now,
        newChapters: there?.newChapters ?? 0,
        // A new source has its own chapter list: count it fresh (and let the next check compare it with what you read).
        totalChapters: there?.totalChapters ?? 0,
        syncedAt: there?.syncedAt,
        cloudFresh: there ? there.cloudFresh : true,
      };
      return {
        ...state,
        entries: {
          ...state.entries,
          [action.to.id]: moved,
          [action.from]: { ...from, favorite: false, favoriteAt: now, ...withStatus(from, null, now), updatedAt: now },
        },
      };
    }

    case 'settings': {
      const settings = { ...state.settings, ...action.patch };
      const now = Date.now();
      if (action.patch.appearance && action.patch.appearance !== state.settings.appearance) settings.appearanceAt = now;
      // Note when each synced setting changed, so the account can keep the most recent choice of each.
      const times = stampChanged(state.settings, settings, now);
      if (times) settings.settingsAt = times;
      return applySettings(state, settings);
    }

    case 'adoptAccount': {
      if (state.syncedUid === action.uid) return state;
      // The phone holds another account's library: don't mix it into this account. (A phone that was never
      // synced, e.g. one used before signing in, keeps its library and merges it into the account instead.)
      const otherAccount = !!state.syncedUid;
      // The Dark/Light choice and the other settings belong to the account too.
      let settings = state.settings;
      if (otherAccount) {
        const reset: Record<string, unknown> = { ...state.settings, appearance: DEFAULT_SETTINGS.appearance, appearanceAt: undefined, settingsAt: undefined };
        for (const key of SYNCED_SETTING_KEYS) reset[key] = DEFAULT_SETTINGS[key];
        settings = reset as unknown as Settings;
      }
      // The other profile's library has not been checked for new chapters yet: do it as soon as it arrives.
      return {
        ...state,
        entries: otherAccount ? {} : state.entries,
        settings,
        syncedUid: action.uid,
        lastUpdateCheck: otherAccount ? null : state.lastUpdateCheck,
      };
    }

    // The account's saved settings arrive from the cloud: for each one the more recent change wins.
    case 'mergeSettings': {
      const merged = mergeSettings(state.settings, action.remote, DEFAULT_SETTINGS, action.now);
      return merged === state.settings ? state : applySettings(state, merged);
    }

    // The account's saved Dark/Light choice arrives from the cloud: the more recent change wins.
    case 'mergeAppearance':
      if (action.at <= (state.settings.appearanceAt ?? 0)) return state;
      return { ...state, settings: { ...state.settings, appearance: action.appearance, appearanceAt: action.at } };

    case 'mergeRemote':
      return { ...state, entries: mergeLibrary(state.entries, action.remote) };

    // Signing out: the phone goes back to how it was on first install (the library stays in the account).
    case 'resetAll':
      return { hydrated: true, entries: {}, settings: DEFAULT_SETTINGS, lastUpdateCheck: null, syncedUid: null };

    case 'reset':
      return { ...state, entries: {}, lastUpdateCheck: null };
  }
}

