/**
 * Provider registry + the only API the screens use for content.
 *
 * ids
 * ---
 * Providers work with their own raw ids. The registry turns them into app-wide ids:
 *   - the default provider (MangaDex) keeps its bare id, so libraries saved before multi-provider
 *     support keep working;
 *   - every other provider is prefixed: "<providerId>:<rawId>".
 * Chapter ids stay raw; they are always used together with the app-wide manga id.
 */
import { mangadexProvider } from './mangadex';
import { mangareadProvider } from './mangaread';
import { asuraProvider } from './asura';
import { rinkoProvider } from './rinko';
import { rinkoNovelsProvider } from './rinkonovels';
import { novelbinProvider } from './novelbin';
import { readnovelfullProvider } from './readnovelfull';
import { freewebnovelProvider } from './freewebnovel';
import { manhuaplusProvider } from './manhuaplus';
import { tcbscansProvider } from './tcbscans';
import { mgekoProvider } from './mgeko';
import { manga18clubProvider } from './manga18club';
import { manhwa18Provider } from './manhwa18';
import { arenascanProvider, hentai20Provider, kingofshojoProvider, rokariProvider, thunderscansProvider } from './themesia';
import { vortexProvider } from './vortex';
import { anilistAnimeProvider } from './anilistAnime';
import { runPool, withTimeout } from '../utils/async';
import { asForeground, waitUntilQuiet } from '../utils/foreground';
import { isExactName, isSameTitle } from '../utils/sameTitle';
import { clearPageCache } from './html';
import { ANIME_SOURCE_ID, kindOfProvider, offersLanguage, type Chapter, type ContentKind, type ContentRating, type Manga, type MangaStats, type MangaType, type Page, type Provider, type SearchOptions } from './types';

export * from './types';
export { clearPageCache };

export const DEFAULT_PROVIDER_ID = mangadexProvider.id;
export const DEFAULT_NOVEL_PROVIDER_ID = rinkoNovelsProvider.id;
export const DEFAULT_ANIME_PROVIDER_ID = ANIME_SOURCE_ID;

const providers: Provider[] = [mangadexProvider, mangareadProvider, kingofshojoProvider, arenascanProvider, vortexProvider, asuraProvider, thunderscansProvider, mgekoProvider, rokariProvider, rinkoProvider, hentai20Provider, manhwa18Provider, manga18clubProvider, manhuaplusProvider, tcbscansProvider, rinkoNovelsProvider, novelbinProvider, readnovelfullProvider, freewebnovelProvider, anilistAnimeProvider];

/** Add a new source. Call once at startup (see README, "Adding a provider"). */
export function registerProvider(p: Provider) {
  if (providers.some((x) => x.id === p.id)) throw new Error(`Provider "${p.id}" is already registered`);
  if (p.id.includes(':')) throw new Error('Provider ids must not contain ":"');
  providers.push(p);
}

export const listProviders = (): readonly Provider[] => providers;

/**
 * The sources to show in the app for one kind of content (manga by default).
 * 18+ sources are left out unless mature titles are switched on.
 */
export const visibleProviders = (showMature: boolean, kind: ContentKind = 'manga'): readonly Provider[] =>
  providers.filter((p) => kindOfProvider(p) === kind && (showMature || !p.adult));

/** The id to actually use: a source that is gone, of the other kind or 18+ (while off) falls back to the kind's default. */
export const usableProviderId = (id: string | undefined, showMature: boolean, kind: ContentKind = 'manga'): string =>
  visibleProviders(showMature, kind).some((p) => p.id === id) ? id! : DEFAULT_BY_KIND[kind];

const DEFAULT_BY_KIND: Record<ContentKind, string> = {
  manga: DEFAULT_PROVIDER_ID,
  novel: DEFAULT_NOVEL_PROVIDER_ID,
  anime: DEFAULT_ANIME_PROVIDER_ID,
};

export function getProvider(id: string | undefined): Provider {
  return providers.find((p) => p.id === id) ?? providers.find((p) => p.id === DEFAULT_PROVIDER_ID)!;
}

/** Which library a title belongs to, worked out from its (app-wide) id. Unknown sources count as manga. */
export const kindOfId = (id: string): ContentKind => kindOfProvider(splitId(id).provider);

export const makeId = (providerId: string, rawId: string) =>
  providerId === DEFAULT_PROVIDER_ID ? rawId : `${providerId}:${rawId}`;

export function splitId(id: string): { provider: Provider; rawId: string } {
  const i = id.indexOf(':');
  if (i > 0) {
    const p = providers.find((x) => x.id === id.slice(0, i));
    if (p) return { provider: p, rawId: id.slice(i + 1) };
  }
  return { provider: getProvider(DEFAULT_PROVIDER_ID), rawId: id };
}

const globalize = (p: Provider, m: Manga): Manga => ({ ...m, id: makeId(p.id, m.id) });
const localize = (m: Manga): Manga => ({ ...m, id: splitId(m.id).rawId });

// ---------------------------------------------------------------------------
// Calls used by the app
// ---------------------------------------------------------------------------

export function searchManga(opts: SearchOptions & { provider?: string }): Promise<Page<Manga>> {
  return asForeground(async () => {
    const p = getProvider(opts.provider);
    const page = await p.search(opts);
    let items = page.items.map((m) => globalize(p, m));
    if (opts.type && opts.type !== 'all') items = await keepType(p, items, opts.type);
    return { ...page, items };
  });
}

// Some sites don't show a title's type in their lists. When a type filter is on, look the real type up once
// (from the title page) and remember it, so such titles are filtered properly instead of slipping through.
const typeCache = new Map<string, MangaType>();

async function keepType(p: Provider, items: Manga[], type: MangaType): Promise<Manga[]> {
  const unknown = items.filter((m) => m.type === 'other' && !typeCache.has(m.id));
  await Promise.allSettled(
    unknown.map(async (m) => {
      const detail = await p.getManga(splitId(m.id).rawId);
      typeCache.set(m.id, detail.type);
    }),
  );
  return items
    .map((m) => (m.type === 'other' && typeCache.has(m.id) ? { ...m, type: typeCache.get(m.id)! } : m))
    .filter((m) => m.type === type);
}

/** Round-robin interleave (best match of each source first), so no single source floods the top of the list. */
function interleave(lists: Manga[][]): Manga[] {
  const items: Manga[] = [];
  for (let i = 0; lists.some((l) => i < l.length); i++) {
    for (const l of lists) if (i < l.length) items.push(l[i]);
  }
  return items;
}

/** Paging state for `searchAll`: how far each source has been read, and which are exhausted or failed. */
export interface MultiSearchState {
  offsets: Record<string, number>;
  done: string[];
}

/**
 * Search every source that offers the chosen language at once and interleave the results
 * (best match of each source first). A source that fails or has no more results is skipped,
 * so one site being down never breaks the search. Pass the returned `state` back for the next page.
 */
export async function searchAll(
  opts: SearchOptions & { kind?: ContentKind },
  state: MultiSearchState = { offsets: {}, done: [] },
  /** Called with everything found so far each time another source answers, so the screen can fill in as results arrive. */
  onProgress?: (items: Manga[]) => void,
): Promise<{ items: Manga[]; state: MultiSearchState; hasMore: boolean }> {
  const mature = opts.ratings.includes('pornographic'); // 18+ sources only take part when mature titles are on
  const kind = opts.kind ?? 'manga';
  const usable = (p: Provider) =>
    kindOfProvider(p) === kind && !state.done.includes(p.id) && offersLanguage(p, opts.language) && (mature || !p.adult);
  const active = providers.filter(usable);
  const answers: (PromiseSettledResult<Page<Manga>> | undefined)[] = active.map(() => undefined);
  const settled = await Promise.all(
    active.map(async (p, i) => {
      const result = await searchManga({ ...opts, provider: p.id, offset: state.offsets[p.id] ?? 0 }).then(
        (value): PromiseSettledResult<Page<Manga>> => ({ status: 'fulfilled', value }),
        (reason): PromiseSettledResult<Page<Manga>> => ({ status: 'rejected', reason }),
      );
      answers[i] = result;
      if (onProgress && result.status === 'fulfilled' && result.value.items.length > 0) {
        try {
          onProgress(interleave(answers.flatMap((r) => (r?.status === 'fulfilled' ? [r.value.items] : []))));
        } catch {
          // a screen that fails to show partial results must not break the search itself
        }
      }
      return result;
    }),
  );

  const offsets = { ...state.offsets };
  const done = [...state.done];
  const lists: Manga[][] = [];
  let firstError: unknown;
  settled.forEach((res, i) => {
    const p = active[i];
    if (res.status === 'rejected') {
      firstError ??= res.reason;
      done.push(p.id);
      return;
    }
    const page = res.value;
    lists.push(page.items);
    offsets[p.id] = page.offset + page.limit;
    if (page.items.length === 0 || page.offset + page.limit >= page.total) done.push(p.id);
  });

  // Every source failed on the very first page: surface the error instead of "nothing found".
  if (active.length > 0 && lists.length === 0 && Object.keys(state.offsets).length === 0) throw firstError;

  const items = interleave(lists);
  const hasMore = providers.some((p) => kindOfProvider(p) === kind && !done.includes(p.id) && offersLanguage(p, opts.language) && (mature || !p.adult));
  return { items, state: { offsets, done }, hasMore };
}

/** A title found on another source, for "switch source". */
export interface SourceMatch {
  providerId: string;
  providerName: string;
  iconUrl?: string;
  /** The title as that source has it (its id already carries the source). */
  manga: Manga;
}

/** A source that does not answer within this long is left out of "switch source" for now. */
const MATCH_TIMEOUT_MS = 30_000;

/**
 * Look for the same title on the other sources: one search per source (all at the same time), keeping only results
 * that are really the same series (see src/utils/sameTitle.ts). Only sources that have the title are returned, the
 * surest match of each source, in the order of the source list. A source that fails or is slow is simply left out.
 */
export async function findOnOtherSources(
  title: { id: string; title: string; altTitle?: string },
  opts: { language: string; ratings: ContentRating[]; showMature: boolean; kind?: ContentKind },
): Promise<SourceMatch[]> {
  const current = splitId(title.id).provider.id;
  const names = [title.title, title.altTitle];
  const sources = visibleProviders(opts.showMature, opts.kind ?? kindOfId(title.id)).filter(
    (p) => p.id !== current && offersLanguage(p, opts.language),
  );
  const found = await Promise.all(
    sources.map(async (p): Promise<SourceMatch | null> => {
      try {
        const page = await withTimeout(
          searchManga({ title: title.title, provider: p.id, type: 'all', order: 'relevance', language: opts.language, ratings: opts.ratings, limit: 15, offset: 0 }),
          MATCH_TIMEOUT_MS,
          `${p.name} did not answer in time.`,
        );
        const same = page.items.filter((m) => isSameTitle(names, [m.title, m.altTitle]));
        if (same.length === 0) return null;
        const best = same.find((m) => names.some((n) => n && isExactName(n, m.title))) ?? same[0];
        return { providerId: p.id, providerName: p.name, iconUrl: p.iconUrl, manga: best };
      } catch {
        return null;
      }
    }),
  );
  return found.filter((m): m is SourceMatch => m !== null);
}

/**
 * Find a manga by its names on the manga sources (used to save the manga an anime is based on). The preferred source
 * (the one chosen in Settings) is asked first; only if it does not have the series are the others asked, all at once,
 * and the first in the source list that has it wins. A source that fails or is slow is left out.
 */
export async function findMangaByNames(
  names: readonly string[],
  opts: { language: string; ratings: ContentRating[]; showMature: boolean; prefer?: string },
): Promise<SourceMatch | null> {
  const queries = [...new Set(names.filter(Boolean))].slice(0, 2); // the English and the romaji name
  if (queries.length === 0) return null;
  const sources = visibleProviders(opts.showMature, 'manga').filter((p) => offersLanguage(p, opts.language));
  const ask = async (p: Provider): Promise<SourceMatch | null> => {
    for (const title of queries) {
      try {
        const page = await withTimeout(
          searchManga({ title, provider: p.id, type: 'all', order: 'relevance', language: opts.language, ratings: opts.ratings, limit: 15, offset: 0 }),
          MATCH_TIMEOUT_MS,
          `${p.name} did not answer in time.`,
        );
        const same = page.items.filter((m) => isSameTitle(names, [m.title, m.altTitle]));
        if (same.length > 0) {
          const best = same.find((m) => names.some((n) => isExactName(n, m.title))) ?? same[0];
          return { providerId: p.id, providerName: p.name, iconUrl: p.iconUrl, manga: best };
        }
      } catch {
        // this source is left out
      }
    }
    return null;
  };
  const first = sources.find((p) => p.id === opts.prefer);
  if (first) {
    const hit = await ask(first);
    if (hit) return hit;
  }
  const rest = await Promise.all(sources.filter((p) => p !== first).map(ask));
  return rest.find((m): m is SourceMatch => m !== null) ?? null;
}

/** True when the source of this title sends very large page images (see `largeImages` in ./types). */
export function hasLargeImages(mangaId: string): boolean {
  return splitId(mangaId).provider.largeImages === true;
}

export function getManga(id: string): Promise<Manga> {
  const { provider, rawId } = splitId(id);
  return asForeground(async () => globalize(provider, await provider.getManga(rawId)));
}

/** A source that does not answer within this long is skipped, so one dead site cannot hold up the update check. */
const LOOKUP_ONE_TIMEOUT_MS = 20_000;
const LOOKUP_BATCH_TIMEOUT_MS = 30_000;
/** Titles of one source looked up at the same time by the update check. */
const LOOKUPS_AT_ONCE = 3;

/**
 * Batch lookup across providers (used by the update checker). Missing titles are skipped.
 * The providers are asked at the same time (each website still gets only a few requests a second), so a slow source
 * does not make the others wait. `onProgress` is told how many more titles have been dealt with.
 */
export async function getMangaByIds(ids: string[], onProgress?: (count: number) => void): Promise<Manga[]> {
  const byProvider = new Map<Provider, string[]>();
  for (const id of ids) {
    const { provider, rawId } = splitId(id);
    byProvider.set(provider, [...(byProvider.get(provider) ?? []), rawId]);
  }
  const lookups = [...byProvider].map(async ([p, raws]): Promise<Manga[]> => {
    try {
      let found: Manga[];
      if (p.getMangaByIds) {
        try {
          found = await withTimeout(p.getMangaByIds(raws), LOOKUP_BATCH_TIMEOUT_MS, `${p.name} did not answer in time.`);
        } finally {
          onProgress?.(raws.length);
        }
      } else {
        // A few titles at a time, and each waits while the user is loading something (see src/utils/foreground.ts):
        // asking for every title at once used to fill the website's line and make a chapter the user opened wait.
        const results: (Manga | undefined)[] = new Array(raws.length).fill(undefined);
        await runPool(raws, LOOKUPS_AT_ONCE, async (r, i) => {
          await waitUntilQuiet();
          try {
            results[i] = await withTimeout(p.getManga(r), LOOKUP_ONE_TIMEOUT_MS, `${p.name} did not answer in time.`);
          } catch {
            // this title is skipped
          } finally {
            onProgress?.(1);
          }
        });
        found = results.filter((m): m is Manga => !!m);
      }
      return found.map((m) => globalize(p, m));
    } catch (e) {
      // One provider being down must not stop updates for the others — unless it's the only one.
      if (byProvider.size === 1) throw e;
      return [];
    }
  });
  return (await Promise.all(lookups)).flat();
}

export async function getChapters(manga: Pick<Manga, 'id' | 'chapterNumbersResetOnNewVolume'>, language: string): Promise<Chapter[]> {
  const { provider, rawId } = splitId(manga.id);
  return provider.getChapters({ ...(manga as Manga), id: rawId }, language);
}

// The page list of a chapter is kept for a few minutes, so the next chapter, fetched while you read the end of this
// one, is there the moment you tap Next (it used to be asked for again: a request in the website's line, plus its gap).
// The picture addresses of some sources expire, so this is short, and `force` (used when a picture fails) asks again.
const CHAPTER_TTL = 5 * 60 * 1000;
const CHAPTER_CACHE_MAX = 30;
type Kept<T> = { at: number; value: Promise<T>; settled: boolean };
/** A request still waiting after this long is not handed out again: the next ask starts a new one. */
const PENDING_STALE_MS = 45 * 1000;

/** Keep the answer of `load` under `key` (also while it is still being fetched). A failed answer is never kept. */
function keepFor<T>(cache: Map<string, Kept<T>>, key: string, force: boolean, load: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  const age = hit ? Date.now() - hit.at : Infinity;
  if (!force && hit && age < CHAPTER_TTL && (hit.settled || age < PENDING_STALE_MS)) return hit.value;
  const entry: Kept<T> = { at: Date.now(), value: load(), settled: false };
  cache.set(key, entry);
  if (cache.size > CHAPTER_CACHE_MAX) cache.delete(cache.keys().next().value as string);
  entry.value.then(
    () => {
      entry.settled = true;
    },
    () => {
      if (cache.get(key) === entry) cache.delete(key);
    },
  );
  return entry.value;
}

const pageListCache = new Map<string, Kept<string[]>>();
const chapterTextCache = new Map<string, Kept<string[]>>();

export function getChapterPages(mangaId: string, chapterId: string, dataSaver: boolean, force = false): Promise<string[]> {
  const key = `${mangaId}|${chapterId}|${dataSaver ? 'saver' : 'full'}`;
  return keepFor(pageListCache, key, force, () => asForeground(() => splitId(mangaId).provider.getChapterPages(chapterId, dataSaver)));
}

/** The paragraphs of a novel chapter (novel sources only). */
export async function getChapterText(mangaId: string, chapterId: string): Promise<string[]> {
  const { provider } = splitId(mangaId);
  if (!provider.getChapterText) throw new Error(`${provider.name} has no text chapters.`);
  return keepFor(chapterTextCache, `${mangaId}|${chapterId}`, false, () => asForeground(() => provider.getChapterText!(chapterId)));
}

/** For tests: forget the kept chapters. */
export function _clearChapterCaches() {
  pageListCache.clear();
  chapterTextCache.clear();
}

export async function getStats(id: string): Promise<MangaStats | null> {
  const { provider, rawId } = splitId(id);
  return provider.getStats ? provider.getStats(rawId) : null;
}

// ---------------------------------------------------------------------------
// Tiny in-memory cache so the detail screen and the reader share data
// ---------------------------------------------------------------------------

const TTL = 10 * 60 * 1000;
/**
 * At most this many titles are kept in each cache, the oldest dropped first. The update check puts the chapter list of
 * every title it refreshes into the cache, and a chapter list can hold over a thousand chapters: without a limit a
 * big library filled the phone's memory with chapter lists nobody asked for again.
 */
const CACHE_MAX = 40;
const mangaCache = new Map<string, { at: number; value: Manga }>();
const chapterCache = new Map<string, { at: number; value: Chapter[] }>();

/** Put `value` in `cache` as the newest entry, dropping the oldest ones above the limit. */
function remember<T>(cache: Map<string, { at: number; value: T }>, key: string, value: T) {
  cache.delete(key); // so it counts as the newest
  cache.set(key, { at: Date.now(), value });
  while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value as string);
}

export async function getMangaCached(id: string, force = false): Promise<Manga> {
  if (force) clearPageCache(); // a manual refresh must see what the website has now
  const hit = mangaCache.get(id);
  if (!force && hit && Date.now() - hit.at < TTL) return hit.value;
  const value = await getManga(id);
  remember(mangaCache, id, value);
  return value;
}

export async function getChaptersCached(manga: Manga, language: string, force = false): Promise<Chapter[]> {
  if (force) clearPageCache();
  const key = `${manga.id}:${language}`;
  const hit = chapterCache.get(key);
  if (!force && hit && Date.now() - hit.at < TTL) return hit.value;
  const value = await asForeground(() => getChapters(manga, language)); // the title screen is waiting for this
  remember(chapterCache, key, value);
  return value;
}

export function primeChapterCache(mangaId: string, language: string, chapters: Chapter[]) {
  remember(chapterCache, `${mangaId}:${language}`, chapters);
}

// Exposed for tests.
export const _internal = { localize };

/** The phone is short of memory: let go of everything that can be fetched again (kept titles, chapter lists, pages). */
export function releaseMemory() {
  mangaCache.clear();
  chapterCache.clear();
  pageListCache.clear();
  chapterTextCache.clear();
  clearPageCache();
}

/** For tests: how many titles each cache holds. */
export const _cacheSizes = () => ({ manga: mangaCache.size, chapters: chapterCache.size });
