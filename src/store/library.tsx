import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState } from 'react-native';
import React, { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useReducer, useRef } from 'react';

import { DEFAULT_ANIME_PROVIDER_ID, kindOfId, usableProviderId } from '../providers';
import { parseStored, serializeState } from './persist';
import type { Scheme } from '../theme';
import type { Chapter, ContentKind, ContentRating, Manga, MangaType } from '../providers/types';
import type { SyncedEntry } from '../sync/merge';
import type { RemoteSettings } from '../sync/settingsSync';
import {
  DEFAULT_SETTINGS,
  reducer,
  type LibraryEntry,
  type MangaLite,
  type ReadingStatus,
  type Settings,
  type State,
  type UpdateResult,
} from './reducer';

export { NOVEL_FONT_SIZES } from './reducer';
export { localDay } from './reducer';
export type { LibraryEntry, MangaLite, ReaderMode, ReadingStatus, ResumePoint, Settings, UpdateResult } from './reducer';

const STORAGE_KEY = 'shadowmoon:state:v1';
/** Where a saved text that could not be read is kept, so it is never lost to an empty library. */
const DAMAGED_KEY = 'shadowmoon:state:v1:damaged';
/** Several changes in a short time are saved together. */
const SAVE_DELAY_MS = 800;

// ---------------------------------------------------------------------------
// Context
// ---------------------------------------------------------------------------

interface LibraryApi {
  state: State;
  toggleFavorite: (m: MangaLite) => void;
  setStatus: (m: MangaLite, status: ReadingStatus | null) => void;
  setRead: (m: MangaLite, keys: string[], read: boolean) => void;
  openChapter: (m: MangaLite, chapter: Chapter) => void;
  syncChapters: (m: MangaLite & { latestUploadedChapter?: string | null }, chapters: Chapter[]) => void;
  clearNew: (id?: string) => void;
  applyUpdates: (results: UpdateResult[]) => void;
  remove: (id: string) => void;
  /** Move a library title to the same series on another source (progress and lists go with it). */
  switchSource: (from: string, to: MangaLite) => void;
  /** Anime: save where you stopped inside an episode (`key` "ep-5"), or clear it with `null`. */
  setResume: (m: MangaLite, key: string | null, seconds: number) => void;
  /** Anime: set the start and finish days ("2026-12-18", or null for none). */
  setWatchDates: (m: MangaLite, startedOn: string | null, finishedOn: string | null) => void;
  /** Anime: tick a whole season as already watched (every episode in `keys`), or untick it. Leaves your dates alone. */
  setSeasonWatched: (m: MangaLite, keys: string[], watched: boolean) => void;
  updateSettings: (patch: Partial<Settings>) => void;
  resetLibrary: () => void;
  /** Used by the sync service: tell the store which account is signed in. */
  adoptAccount: (uid: string) => void;
  /** Used by the sync service: merge the library downloaded from the cloud into this one. */
  mergeRemote: (remote: Record<string, SyncedEntry>) => void;
  /** Used by the sync service: the account's saved Dark/Light choice (the more recent change wins). */
  mergeAppearance: (appearance: Scheme, at: number) => void;
  /** Used by the sync service: merge the settings saved with the account into this phone's (the newer change of each wins). */
  mergeSettings: (remote: RemoteSettings | null) => void;
  /** Back to a fresh install: empty library and default settings. Used when signing out. */
  resetAll: () => void;
}

const Ctx = createContext<LibraryApi | null>(null);

export function LibraryProvider({ children }: { children: React.ReactNode }) {
  const [state, dispatch] = useReducer(reducer, {
    hydrated: false,
    entries: {},
    settings: DEFAULT_SETTINGS,
    lastUpdateCheck: null,
    syncedUid: null,
  });

  // Saving is switched off if the saved library could not be READ (not if there is none): saving then would replace it
  // with an empty one. The app still works for this session, and signed-in readers get their library back from the account.
  const canSave = useRef(true);
  useEffect(() => {
    let alive = true;
    const load = async (attempt: number) => {
      try {
        const raw = await AsyncStorage.getItem(STORAGE_KEY);
        if (!alive) return;
        const result = parseStored(raw);
        if (result.ok) {
          dispatch({ type: 'hydrate', payload: result.payload });
        } else {
          // Damaged text: keep a copy before anything is saved over it.
          await AsyncStorage.setItem(DAMAGED_KEY, raw ?? '').catch(() => {});
          dispatch({ type: 'hydrate', payload: {} });
        }
      } catch {
        if (!alive) return;
        if (attempt < 1) {
          setTimeout(() => void load(attempt + 1), 600); // one more try: reading can fail once for no lasting reason
          return;
        }
        canSave.current = false;
        dispatch({ type: 'hydrate', payload: {} });
      }
    };
    void load(0);
    return () => {
      alive = false;
    };
  }, []);

  // Persist (debounced) after every change once loaded.
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef(state);
  useEffect(() => {
    latest.current = state;
    if (!state.hydrated) return;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      saveTimer.current = null;
      if (canSave.current) AsyncStorage.setItem(STORAGE_KEY, serializeState(state)).catch(() => {});
    }, SAVE_DELAY_MS);
  }, [state]);

  // Leaving the app saves at once. A chapter finished a moment before closing the app (or the phone killing it) would
  // otherwise be lost, because the save above waits a little to batch changes.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active' || !latest.current.hydrated || !saveTimer.current) return;
      clearTimeout(saveTimer.current);
      saveTimer.current = null;
      if (canSave.current) AsyncStorage.setItem(STORAGE_KEY, serializeState(latest.current)).catch(() => {});
    });
    return () => subscription.remove();
  }, []);

  const api = useMemo<LibraryApi>(
    () => ({
      state,
      toggleFavorite: (manga) => dispatch({ type: 'toggleFavorite', manga }),
      setStatus: (manga, status) => dispatch({ type: 'setStatus', manga, status }),
      setRead: (manga, keys, read) => dispatch({ type: 'setRead', manga, keys, read }),
      openChapter: (manga, chapter) => dispatch({ type: 'openChapter', manga, chapter }),
      syncChapters: (manga, chapters) => dispatch({ type: 'syncChapters', manga, chapters }),
      clearNew: (id) => dispatch({ type: 'clearNew', id }),
      applyUpdates: (results) => dispatch({ type: 'applyUpdates', results, at: Date.now() }),
      remove: (id) => dispatch({ type: 'remove', id }),
      switchSource: (from, to) => dispatch({ type: 'switchSource', from, to, now: Date.now() }),
      setResume: (manga, key, seconds) => dispatch({ type: 'setResume', manga, key, seconds, now: Date.now() }),
      setWatchDates: (manga, startedOn, finishedOn) => dispatch({ type: 'setWatchDates', manga, startedOn, finishedOn, now: Date.now() }),
      setSeasonWatched: (manga, keys, watched) => dispatch({ type: 'setSeasonWatched', manga, keys, watched, now: Date.now() }),
      updateSettings: (patch) => dispatch({ type: 'settings', patch }),
      resetLibrary: () => dispatch({ type: 'reset' }),
      adoptAccount: (uid) => dispatch({ type: 'adoptAccount', uid }),
      mergeRemote: (remote) => dispatch({ type: 'mergeRemote', remote }),
      mergeAppearance: (appearance, at) => dispatch({ type: 'mergeAppearance', appearance, at }),
      mergeSettings: (remote) => dispatch({ type: 'mergeSettings', remote, now: Date.now() }),
      resetAll: () => dispatch({ type: 'resetAll' }),
    }),
    [state],
  );

  return <Ctx.Provider value={api}>{children}</Ctx.Provider>;
}

export function useLibrary(): LibraryApi {
  const v = useContext(Ctx);
  if (!v) throw new Error('useLibrary must be used inside LibraryProvider');
  return v;
}

export function useEntry(id: string | undefined): LibraryEntry | undefined {
  const { state } = useLibrary();
  return id ? state.entries[id] : undefined;
}

export function useSettings() {
  const { state, updateSettings } = useLibrary();
  return [state.settings, updateSettings] as const;
}

/** The source Discover, Search and Settings use right now (the manga, novel or anime source, per the chosen kind). */
export function activeProviderId(settings: Settings): string {
  const chosen = { manga: settings.provider, novel: settings.novelProvider, anime: DEFAULT_ANIME_PROVIDER_ID }[settings.contentKind];
  return usableProviderId(chosen, settings.showMature, settings.contentKind);
}

export function contentRatings(settings: Settings): ContentRating[] {
  // 18+ titles (erotica and adult) only appear when "Show mature titles" is on.
  return settings.showMature ? ['safe', 'suggestive', 'erotica', 'pornographic'] : ['safe', 'suggestive'];
}

// ---------------------------------------------------------------------------
// Derived helpers
// ---------------------------------------------------------------------------

export const isInLibrary = (e: LibraryEntry | undefined): e is LibraryEntry => !!e && (e.favorite || e.status !== null);

export function progressOf(e: LibraryEntry | undefined, validKeys?: Set<string>) {
  if (!e) return { read: 0, total: 0, percent: 0 };
  const read = validKeys ? e.readChapters.filter((k) => validKeys.has(k)).length : e.readChapters.length;
  // An anime counts against all the episodes it will have (7 of 12), not only those that have aired.
  const total = Math.max(validKeys ? validKeys.size : e.totalChapters, e.episodes ?? 0);
  const percent = total > 0 ? Math.min(100, Math.round((read / total) * 100)) : 0;
  return { read: Math.min(read, total || read), total, percent };
}

export function toLite(m: Manga): MangaLite {
  const episodes = m.type === 'anime' && m.lastChapter ? Number(m.lastChapter) : undefined;
  return {
    id: m.id,
    title: m.title,
    coverUrl: m.coverUrl,
    type: m.type as MangaType,
    pubStatus: m.pubStatus,
    ...(episodes && Number.isFinite(episodes) ? { episodes } : {}),
  };
}

/** Everything in the library of one kind (manga and light novels are separate libraries). */
export function libraryOfKind(entries: Record<string, LibraryEntry>, kind: ContentKind): LibraryEntry[] {
  return Object.values(entries).filter((e) => isInLibrary(e) && kindOfId(e.id) === kind);
}

/** The library the user is looking at: the entries of the chosen kind (see Settings, "I read"). */
export function useKindLibrary(): LibraryEntry[] {
  const { state } = useLibrary();
  return useMemo(() => libraryOfKind(state.entries, state.settings.contentKind), [state.entries, state.settings.contentKind]);
}

export function useLibraryList(filter: 'all' | 'favorite' | ReadingStatus) {
  const all = useKindLibrary();
  return useMemo(() => {
    const list = all;
    if (filter === 'all') return list;
    if (filter === 'favorite') return list.filter((e) => e.favorite);
    return list.filter((e) => e.status === filter);
  }, [all, filter]);
}

export function useTotalNew() {
  const list = useKindLibrary();
  return useMemo(() => list.reduce((n, e) => n + e.newChapters, 0), [list]);
}

/** A function with a permanent identity that always runs the latest `fn` (handy for effects and listeners). */
export function useStableCallback<T extends (...args: any[]) => any>(fn: T): T {
  const ref = useRef(fn);
  useLayoutEffect(() => {
    ref.current = fn;
  });
  return useCallback((...args: Parameters<T>): ReturnType<T> => ref.current(...args), []) as T;
}
