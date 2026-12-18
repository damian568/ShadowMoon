import React, { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { getChapters, getMangaByIds, isAnimeId, primeChapterCache, shortProgressLabel, splitId } from '../providers';
import { interleaveBy, runPool, withTimeout } from '../utils/async';
import { waitUntilQuiet } from '../utils/foreground';
import { SLOW_CHAPTERS_MS } from '../utils/diagnostics';
import { note, reportProblem, reportSlow } from './diagnostics';
import { libraryOfKind, toLite, useLibrary, useStableCallback, type UpdateResult } from './library';

/** Chapter lists fetched at the same time. Each website is still asked politely (see src/providers/html.ts). */
const REFRESH_PARALLEL = 4;
/** A source that does not send a title's chapters within this long is skipped for now and tried again next time. */
const CHAPTERS_TIMEOUT_MS = 30_000;
/** Found updates are put into the library in groups of this many, so the Updates page fills while checking. */
const FLUSH_EVERY = 4;

interface UpdatesApi {
  checking: boolean;
  progress: { done: number; total: number } | null;
  error: string | null;
  checkNow: () => Promise<void>;
}

const Ctx = createContext<UpdatesApi | null>(null);

/**
 * Checks the sources for new chapters of everything in the library you are looking at (manga or light novels).
 * 1. One batched request (100 titles each) returns `latestUploadedChapter` for every title.
 * 2. Only titles where that changed get their chapter list re-fetched.
 * Runs on launch and whenever the app returns to the foreground (if the last check is stale).
 */
export function UpdatesProvider({ children }: { children: React.ReactNode }) {
  const { state, applyUpdates } = useLibrary();
  const kind = state.settings.contentKind;

  // A check belongs to one library: this profile's manga, or this profile's light novels. When the profile or the kind
  // changes, the check that was running is dropped (it never touches the library now on screen) and what the page
  // shows ("Checking 12/40…", errors) is only ever about the library in view.
  const scope = `${state.syncedUid ?? ''}|${kind}`;
  const scopeRef = useRef(scope);
  useLayoutEffect(() => {
    scopeRef.current = scope;
  });
  /** The scope of the check that is running (one at a time). */
  const running = useRef<string | null>(null);
  const [checkingScope, setCheckingScope] = useState<string | null>(null);
  const [progressOf, setProgressOf] = useState<{ scope: string; done: number; total: number } | null>(null);
  const [errorOf, setErrorOf] = useState<{ scope: string; message: string } | null>(null);
  const checking = checkingScope === scope;
  const progress = useMemo<UpdatesApi['progress']>(
    () => (progressOf && progressOf.scope === scope ? { done: progressOf.done, total: progressOf.total } : null),
    [progressOf, scope],
  );
  const error = errorOf && errorOf.scope === scope ? errorOf.message : null;

  const checkNow = useStableCallback(async () => {
    const mine = scope;
    if (running.current === mine) return;
    // Still the library on screen, and still the check that was started for it?
    const alive = () => scopeRef.current === mine && running.current === mine;
    const tracked = libraryOfKind(state.entries, state.settings.contentKind);
    const language = state.settings.language;
    const entries = state.entries;
    running.current = mine; // a check running for another library is dropped by this
    note(`update check started (${tracked.length} titles)`);
    setCheckingScope(mine);
    setErrorOf(null);
    const report = (done: number, total: number) => {
      if (alive()) setProgressOf({ scope: mine, done, total });
    };
    // Results are put into the library as they come in (not all at the end), so the Updates page fills up while the
    // check is still running and a slow source never hides what the fast ones already found.
    let waiting: UpdateResult[] = [];
    const flush = () => {
      if (waiting.length === 0) return;
      if (alive()) applyUpdates(waiting);
      waiting = [];
    };
    try {
      const ids = tracked.map((e) => e.id);
      const toRefresh: { manga: Awaited<ReturnType<typeof getMangaByIds>>[number]; result: UpdateResult }[] = [];

      // 1. Ask every source about its titles (all sources at the same time).
      let looked = 0;
      report(0, ids.length);
      for (let i = 0; i < ids.length; i += 100) {
        const chunk = ids.slice(i, i + 100);
        const mangas = await getMangaByIds(chunk, (count) => {
          looked += count;
          report(Math.min(looked, ids.length), ids.length);
        });
        if (!alive()) return;
        for (const m of mangas) {
          const e = entries[m.id];
          if (!e) continue;
          const result: UpdateResult = { id: m.id, meta: toLite(m), latestUploadedChapter: m.latestUploadedChapter };
          if (e.cloudFresh || !e.syncedAt || (e.latestUploadedChapter ?? null) !== (m.latestUploadedChapter ?? null)) {
            toRefresh.push({ manga: m, result });
          } else {
            waiting.push(result); // nothing changed for this title
          }
        }
      }
      flush();

      // 2. Only the titles that changed (or are new to this phone) get their chapter list fetched. Several at once,
      //    alternating between sources, so every source stays busy and none is hit many times in a row.
      report(0, toRefresh.length);
      let done = 0;
      const queue = interleaveBy(toRefresh, (x) => splitId(x.manga.id).provider.id);
      await runPool(queue, REFRESH_PARALLEL, async ({ manga, result }) => {
        if (!alive()) return;
        await waitUntilQuiet(); // a chapter the user is opening goes first
        if (!alive()) return;
        const startedAt = Date.now();
        try {
          const chapters = await withTimeout(getChapters(manga, language), CHAPTERS_TIMEOUT_MS, 'The source did not answer in time.');
          const took = Date.now() - startedAt;
          if (took >= SLOW_CHAPTERS_MS) reportSlow(`Update check: chapters from ${splitId(manga.id).provider.name}`, took, `For example "${manga.title}".`);
          primeChapterCache(manga.id, language, chapters);
          const last = chapters[chapters.length - 1];
          result.totalChapters = chapters.length;
          result.chapterKeys = chapters.map((c) => c.key);
          result.latestChapterLabel = last ? shortProgressLabel(last, isAnimeId(manga.id)) : undefined;
          result.latestChapterAt = last?.readableAt;
        } catch (e) {
          // Leave latestUploadedChapter unchanged so it is retried next time.
          result.latestUploadedChapter = entries[manga.id]?.latestUploadedChapter ?? null;
          // Saved per source (not per title), so one source being down is one problem with a count.
          reportProblem('update', `Update check: chapters from ${splitId(manga.id).provider.name} did not load`, `For example "${manga.title}": ${e instanceof Error ? e.message : String(e)}`);
        }
        if (!alive()) return;
        waiting.push(result);
        done += 1;
        report(done, toRefresh.length);
        if (waiting.length >= FLUSH_EVERY) flush();
      });
      if (!alive()) return;
      flush();
      if (tracked.length === 0 || toRefresh.length === 0) applyUpdates([]); // nothing to refresh: still note that a check ran
    } catch (e: any) {
      reportProblem('update', 'Update check failed', e?.message ?? 'Could not check for updates');
      if (alive()) {
        flush();
        setErrorOf({ scope: mine, message: e?.message ?? 'Could not check for updates' });
      }
    } finally {
      note('update check ended');
      if (running.current === mine) running.current = null;
      setCheckingScope((current) => (current === mine ? null : current));
      setProgressOf((current) => (current?.scope === mine ? null : current));
    }
  });

  // Automatic checks: after loading, and when coming back to the app.
  const maybeAutoCheck = useStableCallback(() => {
    if (!state.hydrated) return;
    const staleMs = state.settings.autoUpdateMinutes * 60 * 1000;
    if (staleMs <= 0) return;
    if (!state.lastUpdateCheck || Date.now() - state.lastUpdateCheck > staleMs) checkNow();
  });

  // After loading, and when switching between manga and novels: check the library in view (if it is stale).
  useEffect(() => {
    if (state.hydrated) maybeAutoCheck();
  }, [kind, state.hydrated, maybeAutoCheck]);

  // A library that just arrived from the account (another profile, a new phone) is checked right away, so its new
  // chapters show up on the Updates page without waiting for the next scheduled check. Each title is tried once per
  // profile, so a title whose source is down cannot make this repeat forever.
  const freshIds = useMemo(
    () => libraryOfKind(state.entries, kind).filter((e) => e.cloudFresh).map((e) => e.id),
    [state.entries, kind],
  );
  const tried = useRef(new Set<string>());
  const profileKey = state.syncedUid ?? '';
  const autoCheck = state.settings.autoUpdateMinutes > 0;
  useEffect(() => {
    if (!state.hydrated || checking || !autoCheck) return;
    const todo = freshIds.filter((id) => !tried.current.has(`${profileKey}|${id}`));
    if (todo.length === 0) return;
    for (const id of todo) tried.current.add(`${profileKey}|${id}`);
    void checkNow();
  }, [freshIds, checking, state.hydrated, autoCheck, profileKey, checkNow]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => s === 'active' && maybeAutoCheck());
    return () => sub.remove();
  }, [maybeAutoCheck]);

  return <Ctx.Provider value={{ checking, progress, error, checkNow }}>{children}</Ctx.Provider>;
}

export function useUpdates(): UpdatesApi {
  const v = useContext(Ctx);
  if (!v) throw new Error('useUpdates must be used inside UpdatesProvider');
  return v;
}
