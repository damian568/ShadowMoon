/**
 * Anime, from AniList (https://docs.anilist.co): a free, documented GraphQL API that needs no key and allows apps to use it.
 *
 * AniList has no video. ShadowMoon tracks anime with it (lists, episodes watched, where you stopped, dates, the weekly
 * airing calendar) and the "Watch" buttons open the official streaming sites AniList lists for each anime
 * (Crunchyroll, Netflix, official YouTube channels, …).
 *
 * As a provider, an anime is a "title" and its episodes are "chapters" (key `ep-<n>`, one per episode that has aired),
 * so the library, sync, profiles and the new-episode check work exactly as they do for manga. `latestUploadedChapter`
 * is the number of aired episodes, so the update check sees a new episode the moment it airs.
 */
import { REQUEST_TIMEOUT_MS, withDeadline } from '../utils/net';
import { ANIME_SOURCE_ID, type Chapter, type Manga, type Page, type Provider, type SearchOptions, type SortOrder } from './types';

const ENDPOINT = 'https://graphql.anilist.co';
/** AniList allows about 90 requests a minute (fewer when it is busy): one request at a time, with a small gap. */
const GAP_MS = 700;
/** When AniList says "too many requests", wait this long at most before the one retry. */
const MAX_RETRY_WAIT_MS = 30_000;

// ---------------------------------------------------------------------------
// Requests
// ---------------------------------------------------------------------------

let line: Promise<unknown> = Promise.resolve();
let lastAt = 0;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function post<T>(query: string, variables: Record<string, unknown>): Promise<T> {
  const send = () =>
    withDeadline(REQUEST_TIMEOUT_MS, (signal) =>
      fetch(ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ query, variables }),
        signal,
      }),
    );
  // One request at a time, so a burst (the update check, the calendar's pages) never runs into AniList's limit.
  const run = line.then(async () => {
    const wait = lastAt + GAP_MS - Date.now();
    if (wait > 0) await sleep(wait);
    lastAt = Date.now();
    let res = await send();
    if (res.status === 429) {
      const seconds = Number(res.headers?.get?.('Retry-After'));
      await sleep(Math.min(MAX_RETRY_WAIT_MS, Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 5000));
      lastAt = Date.now();
      res = await send();
    }
    const json = (await res.json().catch(() => null)) as { data?: T; errors?: { message?: string }[] } | null;
    if (!res.ok || !json?.data) {
      const message = json?.errors?.[0]?.message;
      throw new Error(res.status === 429 ? 'AniList is busy right now. Try again in a minute.' : `AniList: ${message ?? `error ${res.status}`}`);
    }
    return json.data;
  });
  line = run.catch(() => {});
  return run;
}

// ---------------------------------------------------------------------------
// AniList shapes
// ---------------------------------------------------------------------------

export interface FuzzyDate {
  year: number | null;
  month: number | null;
  day: number | null;
}

export type AiringStatus = 'FINISHED' | 'RELEASING' | 'NOT_YET_RELEASED' | 'CANCELLED' | 'HIATUS';

export interface RawAnime {
  id: number;
  title: { romaji: string | null; english: string | null; native: string | null };
  synonyms?: string[] | null;
  description?: string | null;
  coverImage?: { extraLarge?: string | null; large?: string | null; color?: string | null } | null;
  bannerImage?: string | null;
  format?: string | null;
  status?: AiringStatus | null;
  episodes?: number | null;
  duration?: number | null;
  season?: string | null;
  seasonYear?: number | null;
  startDate?: FuzzyDate | null;
  endDate?: FuzzyDate | null;
  averageScore?: number | null;
  popularity?: number | null;
  genres?: string[] | null;
  isAdult?: boolean | null;
  siteUrl?: string | null;
  updatedAt?: number | null;
  studios?: { nodes: { name: string }[] } | null;
  nextAiringEpisode?: { airingAt: number; episode: number } | null;
  externalLinks?: { site: string; url: string | null; type?: string | null; color?: string | null; icon?: string | null; language?: string | null }[] | null;
  streamingEpisodes?: { title: string | null; url: string | null; site: string | null; thumbnail?: string | null }[] | null;
  airingSchedule?: { nodes: { airingAt: number; episode: number }[] } | null;
  relations?: { edges: { relationType: string | null; node: RawRelated | null }[] } | null;
}

/** A title related to an anime (its source manga, sequels, …). */
export interface RawRelated {
  id: number;
  type: 'ANIME' | 'MANGA' | null;
  format: string | null;
  title: { romaji: string | null; english: string | null; native: string | null };
  synonyms?: string[] | null;
  coverImage?: { large?: string | null } | null;
  countryOfOrigin?: string | null;
  status?: AiringStatus | null;
  episodes?: number | null;
  seasonYear?: number | null;
  startDate?: FuzzyDate | null;
  isAdult?: boolean | null;
}

/** What lists need (search, Discover, the update check). */
const LIST_FIELDS = `
  id title { romaji english native } synonyms coverImage { extraLarge large } format status episodes
  season seasonYear startDate { year month day } averageScore popularity genres isAdult updatedAt
  nextAiringEpisode { airingAt episode }`;

/** What a related title needs (its source manga, the other seasons). */
const RELATED_FIELDS = `id type format title { romaji english native } synonyms coverImage { large } countryOfOrigin
  status episodes seasonYear startDate { year month day } isAdult`;

/** Everything the anime page shows. */
const DETAIL_FIELDS = `${LIST_FIELDS}
  description(asHtml: false) bannerImage duration endDate { year month day } siteUrl
  coverImage { extraLarge large color }
  studios(isMain: true) { nodes { name } }
  externalLinks { site url type color icon language }
  streamingEpisodes { title url site thumbnail }
  airingSchedule(perPage: 50) { nodes { airingAt episode } }
  relations { edges { relationType(version: 2) node { ${RELATED_FIELDS} } } }`;

// ---------------------------------------------------------------------------
// Converting
// ---------------------------------------------------------------------------

/** AniList's formats, as shown in the app. */
export const FORMAT_LABELS: Record<string, string> = {
  TV: 'TV',
  TV_SHORT: 'TV short',
  MOVIE: 'Movie',
  SPECIAL: 'Special',
  OVA: 'OVA',
  ONA: 'ONA',
  MUSIC: 'Music',
};

const PUB_STATUS: Record<AiringStatus, string> = {
  RELEASING: 'ongoing',
  FINISHED: 'completed',
  NOT_YET_RELEASED: 'upcoming',
  CANCELLED: 'cancelled',
  HIATUS: 'hiatus',
};

/** AniList descriptions carry a little HTML (<br>, <i>) even as plain text. */
export function cleanDescription(text: string | null | undefined): string {
  return (text ?? '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&quot;/g, '"')
    .replace(/&#039;|&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** The English title when there is one (most readers search that way), the romaji one otherwise. */
export function titleOf(a: Pick<RawAnime, 'title'>): string {
  return a.title.english || a.title.romaji || a.title.native || 'Untitled';
}

/**
 * How many episodes can be watched now. A running anime: the one before the next to air. A finished one: all of them.
 * Without either (a long series AniList has no schedule for), the episodes its schedule says have aired.
 */
export function airedEpisodes(a: Pick<RawAnime, 'status' | 'episodes' | 'nextAiringEpisode' | 'airingSchedule'>, nowSec = Date.now() / 1000): number {
  if (a.nextAiringEpisode) return Math.max(0, a.nextAiringEpisode.episode - 1);
  if (a.status === 'NOT_YET_RELEASED') return 0;
  const fromSchedule = Math.max(0, ...(a.airingSchedule?.nodes ?? []).filter((n) => n.airingAt <= nowSec).map((n) => n.episode));
  if (a.status === 'FINISHED' || a.status === 'CANCELLED') return Math.max(a.episodes ?? 0, fromSchedule);
  return fromSchedule || (a.status === 'HIATUS' ? (a.episodes ?? 0) : 0);
}

export function toManga(a: RawAnime): Manga {
  const aired = airedEpisodes(a);
  return {
    id: String(a.id),
    title: titleOf(a),
    altTitle: a.title.romaji && a.title.romaji !== titleOf(a) ? a.title.romaji : (a.title.native ?? undefined),
    description: cleanDescription(a.description),
    coverUrl: a.coverImage?.large || a.coverImage?.extraLarge || '',
    coverUrlLarge: a.coverImage?.extraLarge || a.coverImage?.large || '',
    type: 'anime',
    originalLanguage: 'ja',
    pubStatus: a.status ? PUB_STATUS[a.status] : 'unknown',
    year: a.seasonYear ?? a.startDate?.year ?? null,
    contentRating: a.isAdult ? 'pornographic' : 'safe',
    tags: a.genres ?? [],
    authors: a.studios?.nodes.map((s) => s.name) ?? [],
    // The planned number of episodes (unknown for long-running series).
    lastChapter: a.episodes ? String(a.episodes) : null,
    // Changes the moment a new episode airs: the update check then fetches the episode list again.
    latestUploadedChapter: `${aired}`,
    availableLanguages: [],
    chapterNumbersResetOnNewVolume: false,
  };
}

/** "Episode 5 - The Title" (Crunchyroll's naming on AniList) -> 5. */
function episodeNumberOf(title: string | null): number | null {
  const m = /(?:episode|ep\.?)\s*(\d+)/i.exec(title ?? '');
  return m ? Number(m[1]) : null;
}

/** The aired episodes as chapters (oldest first), with each one's air time and official link when AniList knows them. */
export function episodesOf(a: RawAnime, nowSec = Date.now() / 1000): Chapter[] {
  const aired = airedEpisodes(a, nowSec);
  const airedAt = new Map<number, number>();
  for (const n of a.airingSchedule?.nodes ?? []) airedAt.set(n.episode, n.airingAt);
  const streams = new Map<number, { title: string | null; url: string | null }>();
  for (const s of a.streamingEpisodes ?? []) {
    const n = episodeNumberOf(s.title);
    if (n !== null && !streams.has(n)) streams.set(n, s);
  }
  const out: Chapter[] = [];
  for (let n = 1; n <= aired; n++) {
    const stream = streams.get(n);
    const at = airedAt.get(n);
    // "Episode 5 - The Title" -> "The Title"
    const name = stream?.title?.replace(/^\s*(?:episode|ep\.?)\s*\d+\s*[-–:]?\s*/i, '').trim() || null;
    out.push({
      id: String(n),
      key: `ep-${n}`,
      chapter: String(n),
      volume: null,
      title: name,
      pages: 1,
      externalUrl: stream?.url ?? null,
      readableAt: at ? new Date(at * 1000).toISOString() : '',
      group: null,
    });
  }
  return out;
}

/** An app-wide anime id ("anilist:16498") -> AniList's number. */
export const anilistNumber = (id: string): number => Number(id.slice(id.lastIndexOf(':') + 1));
const globalId = (rawId: number | string) => `${ANIME_SOURCE_ID}:${rawId}`;

// ---------------------------------------------------------------------------
// Details (the anime page), kept for a few minutes so the page and the provider calls share one request
// ---------------------------------------------------------------------------

export interface StreamLink {
  site: string;
  url: string;
  color: string | null;
  icon: string | null;
  language: string | null;
}

export interface AnimeDetails {
  /** With its app-wide id. */
  manga: Manga;
  episodes: Chapter[];
  raw: RawAnime;
  /** Official places to watch it, as listed on AniList. */
  streams: StreamLink[];
  /** Episodes still to air that AniList has a time for (unix seconds), soonest first. */
  upcoming: { episode: number; airingAt: number }[];
  /** The manga, manhwa or manhua the anime is made from, when AniList knows it. */
  sourceManga: SourceManga | null;
}

export interface SourceManga {
  anilistId: number;
  /** The English title when there is one. */
  title: string;
  /** Every name it is known by (to find it on the manga sources). */
  names: string[];
  coverUrl: string;
  /** "Manga", "Manhwa" or "Manhua", from its country. */
  kindLabel: string;
}

const COMIC_KIND: Record<string, string> = { JP: 'Manga', KR: 'Manhwa', CN: 'Manhua', TW: 'Manhua' };

/**
 * The comic an anime is adapted from: a related title of type MANGA (not a light novel) that is its source, or, failing
 * that, an adaptation of the same story.
 */
export function sourceMangaOf(a: Pick<RawAnime, 'relations'>): SourceManga | null {
  const comics = (a.relations?.edges ?? []).filter(
    (e) => e.node?.type === 'MANGA' && (e.node.format === 'MANGA' || e.node.format === 'ONE_SHOT'),
  );
  const edge = comics.find((e) => e.relationType === 'SOURCE') ?? comics.find((e) => e.relationType === 'ADAPTATION');
  const n = edge?.node;
  if (!n) return null;
  const names = [n.title.english, n.title.romaji, n.title.native, ...(n.synonyms ?? [])].filter((x): x is string => !!x);
  return {
    anilistId: n.id,
    title: titleOf(n),
    names: [...new Set(names)],
    coverUrl: n.coverImage?.large ?? '',
    kindLabel: COMIC_KIND[n.countryOfOrigin ?? ''] ?? 'Manga',
  };
}

const DETAIL_TTL = 5 * 60 * 1000;
const detailCache = new Map<number, { at: number; value: Promise<AnimeDetails> }>();

export function detailsFrom(raw: RawAnime, nowSec = Date.now() / 1000): AnimeDetails {
  const streams: StreamLink[] = [];
  for (const l of raw.externalLinks ?? []) {
    if (l.type === 'STREAMING' && l.url && !streams.some((s) => s.url === l.url)) {
      streams.push({ site: l.site, url: l.url, color: l.color ?? null, icon: l.icon ?? null, language: l.language ?? null });
    }
  }
  const upcoming = (raw.airingSchedule?.nodes ?? []).filter((n) => n.airingAt > nowSec).sort((a, b) => a.airingAt - b.airingAt);
  if (raw.nextAiringEpisode && !upcoming.some((u) => u.episode === raw.nextAiringEpisode!.episode)) upcoming.unshift(raw.nextAiringEpisode);
  return { manga: { ...toManga(raw), id: globalId(raw.id) }, episodes: episodesOf(raw, nowSec), raw, streams, upcoming, sourceManga: sourceMangaOf(raw) };
}

/** Everything about one anime. `id` is AniList's number or the app-wide id. */
export function getAnimeDetails(id: number | string, force = false): Promise<AnimeDetails> {
  const n = typeof id === 'number' ? id : anilistNumber(id);
  const hit = detailCache.get(n);
  if (!force && hit && Date.now() - hit.at < DETAIL_TTL) return hit.value;
  const value = post<{ Media: RawAnime | null }>(`query ($id: Int) { Media(id: $id, type: ANIME) { ${DETAIL_FIELDS} } }`, { id: n }).then((d) => {
    if (!d.Media) throw new Error('This anime is not on AniList any more.');
    return detailsFrom(d.Media);
  });
  detailCache.set(n, { at: Date.now(), value });
  value.catch(() => {
    if (detailCache.get(n)?.value === value) detailCache.delete(n);
  });
  if (detailCache.size > 40) detailCache.delete(detailCache.keys().next().value as number);
  return value;
}

// ---------------------------------------------------------------------------
// Lists (search and Discover)
// ---------------------------------------------------------------------------

export type AnimeSort = 'POPULARITY_DESC' | 'TRENDING_DESC' | 'SCORE_DESC' | 'START_DATE_DESC' | 'SEARCH_MATCH';

export interface AnimeFilter {
  search?: string;
  sort: AnimeSort;
  status?: AiringStatus;
  season?: 'WINTER' | 'SPRING' | 'SUMMER' | 'FALL';
  seasonYear?: number;
  /** Anime with every one of these genres. */
  genres?: string[];
  format?: string;
  /** Anime that started in this year (any season; movies have no season). */
  year?: number;
  /** Include 18+ anime. */
  adult: boolean;
  page?: number;
  perPage?: number;
}

const LIST_QUERY = `
query ($page: Int, $perPage: Int, $search: String, $sort: [MediaSort], $status: MediaStatus, $season: MediaSeason, $seasonYear: Int, $isAdult: Boolean, $genres: [String], $format: MediaFormat, $year: String) {
  Page(page: $page, perPage: $perPage) {
    pageInfo { total hasNextPage }
    media(type: ANIME, search: $search, sort: $sort, status: $status, season: $season, seasonYear: $seasonYear, isAdult: $isAdult, genre_in: $genres, format: $format, startDate_like: $year) { ${LIST_FIELDS} }
  }
}`;

/** A page of anime, with app-wide ids. */
export async function browseAnime(f: AnimeFilter): Promise<{ items: Manga[]; total: number; hasMore: boolean }> {
  const data = await post<{ Page: { pageInfo: { total: number; hasNextPage: boolean }; media: RawAnime[] } }>(LIST_QUERY, {
    page: f.page ?? 1,
    perPage: f.perPage ?? 20,
    search: f.search || undefined,
    sort: [f.sort],
    status: f.status,
    season: f.season,
    seasonYear: f.seasonYear,
    // genre_in keeps the anime that have every one of the genres (checked against the live API).
    genres: f.genres?.length ? f.genres : undefined,
    format: f.format || undefined,
    year: f.year ? `${f.year}%` : undefined,
    // Without mature titles, 18+ anime are left out; with them, everything is shown.
    isAdult: f.adult ? undefined : false,
  });
  return {
    items: data.Page.media.map((m) => ({ ...toManga(m), id: globalId(m.id) })),
    total: data.Page.pageInfo.total,
    hasMore: data.Page.pageInfo.hasNextPage,
  };
}

/** AniList's anime genres ("Hentai" only shows with mature titles on). */
export const ANIME_GENRES = [
  'Action', 'Adventure', 'Comedy', 'Drama', 'Ecchi', 'Fantasy', 'Horror', 'Mahou Shoujo', 'Mecha', 'Music', 'Mystery',
  'Psychological', 'Romance', 'Sci-Fi', 'Slice of Life', 'Sports', 'Supernatural', 'Thriller', 'Hentai',
] as const;
export const ADULT_GENRES = new Set(['Hentai']);

export const ANIME_FORMAT_FILTERS = ['TV', 'MOVIE', 'ONA', 'OVA', 'SPECIAL', 'TV_SHORT'] as const;

export const ANIME_STATUS_FILTERS: { key: AiringStatus; label: string }[] = [
  { key: 'RELEASING', label: 'Airing' },
  { key: 'FINISHED', label: 'Finished' },
  { key: 'NOT_YET_RELEASED', label: 'Upcoming' },
];

/** The anime season a date falls in (AniList's seasons: Winter = Jan–Mar, Spring = Apr–Jun, …). */
export function seasonOf(date: Date): { season: 'WINTER' | 'SPRING' | 'SUMMER' | 'FALL'; year: number } {
  const seasons = ['WINTER', 'SPRING', 'SUMMER', 'FALL'] as const;
  return { season: seasons[Math.floor(date.getMonth() / 3)], year: date.getFullYear() };
}

const SORTS: Partial<Record<SortOrder, AnimeSort>> = {
  followedCount: 'POPULARITY_DESC',
  rating: 'SCORE_DESC',
  createdAt: 'START_DATE_DESC',
};

// ---------------------------------------------------------------------------
// The other seasons
// ---------------------------------------------------------------------------

/** One anime of the same series (a season, a movie, …). */
export interface SeasonItem {
  /** App-wide id. */
  id: string;
  title: string;
  coverUrl: string;
  format: string | null;
  status: AiringStatus | null;
  episodes: number | null;
  year: number | null;
  startDate: FuzzyDate | null;
  isAdult: boolean;
}

/** The links that lead from one season to the next. */
const CHAIN = new Set(['PREQUEL', 'SEQUEL']);
/** Other anime of the same story shown under "Related" (not a season of their own line). */
const RELATED = new Set(['SIDE_STORY', 'SPIN_OFF', 'ALTERNATIVE', 'PARENT', 'SUMMARY']);

export function seasonItemOf(n: RawRelated): SeasonItem {
  return {
    id: globalId(n.id),
    title: titleOf(n),
    coverUrl: n.coverImage?.large ?? '',
    format: n.format ?? null,
    status: n.status ?? null,
    episodes: n.episodes ?? null,
    year: n.seasonYear ?? n.startDate?.year ?? null,
    startDate: n.startDate ?? null,
    isAdult: !!n.isAdult,
  };
}

/** The anime next to this one in its series (the one before and the one after). */
export function chainNeighbours(a: Pick<RawAnime, 'relations'>): RawRelated[] {
  return (a.relations?.edges ?? [])
    .filter((e) => e.node?.type === 'ANIME' && CHAIN.has(e.relationType ?? ''))
    .map((e) => e.node!);
}

/** Spin-offs, side stories and other versions directly linked to this anime. */
export function relatedAnimeOf(a: Pick<RawAnime, 'relations'>): { relation: string; item: SeasonItem }[] {
  return (a.relations?.edges ?? [])
    .filter((e) => e.node?.type === 'ANIME' && RELATED.has(e.relationType ?? ''))
    .map((e) => ({ relation: e.relationType!, item: seasonItemOf(e.node!) }));
}

const dateKey = (d: FuzzyDate | null) => (d?.year ? d.year * 10000 + (d.month ?? 12) * 100 + (d.day ?? 31) : Number.MAX_SAFE_INTEGER);

/** In the order they came out; one with no date yet (announced) goes last. */
export function orderSeasons(items: SeasonItem[]): SeasonItem[] {
  return [...items].sort((a, b) => dateKey(a.startDate) - dateKey(b.startDate) || anilistNumber(a.id) - anilistNumber(b.id));
}

/**
 * What ticking a season as watched marks: its episodes ("ep-1" … "ep-12") and the title to save. A finished season's
 * episodes are known from the list; for one still airing (or with no count) its page is asked how many are out.
 * Null for a season that has not started.
 */
export async function seasonToMark(item: SeasonItem): Promise<{ lite: { id: string; title: string; coverUrl: string; type: 'anime'; pubStatus?: string; episodes?: number }; keys: string[] } | null> {
  if (item.status === 'NOT_YET_RELEASED') return null;
  const lite = { id: item.id, title: item.title, coverUrl: item.coverUrl, type: 'anime' as const };
  if ((item.status === 'FINISHED' || item.status === 'CANCELLED') && item.episodes) {
    const keys = Array.from({ length: item.episodes }, (_, i) => `ep-${i + 1}`);
    return { lite: { ...lite, pubStatus: PUB_STATUS[item.status], episodes: item.episodes }, keys };
  }
  const d = await getAnimeDetails(item.id);
  if (d.episodes.length === 0) return null;
  return {
    lite: { ...lite, pubStatus: d.manga.pubStatus, ...(d.raw.episodes ? { episodes: d.raw.episodes } : {}) },
    keys: d.episodes.map((e) => e.key),
  };
}

/** A long series is walked this many steps at most, so one with dozens of entries cannot run on and on. */
const MAX_SEASON_ROUNDS = 8;
const MAX_SEASONS = 40;
const SERIES_TTL = 30 * 60 * 1000;
const seriesCache = new Map<number, { at: number; value: Promise<SeasonItem[]> }>();

/**
 * Every season of an anime's series, in release order (this anime included): its sequels and prequels, and theirs,
 * and so on. AniList only links each anime to its neighbours, so the series is walked one step at a time, asking for
 * all the newly found anime at once in each step.
 */
export function getSeasons(details: Pick<AnimeDetails, 'raw'>): Promise<SeasonItem[]> {
  const start = details.raw;
  const hit = seriesCache.get(start.id);
  if (hit && Date.now() - hit.at < SERIES_TTL) return hit.value;
  const value = (async () => {
    const found = new Map<number, SeasonItem>([[start.id, seasonItemOf(start as RawRelated)]]);
    let frontier: number[] = [];
    for (const n of chainNeighbours(start)) {
      if (!found.has(n.id)) {
        found.set(n.id, seasonItemOf(n));
        frontier.push(n.id);
      }
    }
    for (let round = 0; round < MAX_SEASON_ROUNDS && frontier.length > 0 && found.size < MAX_SEASONS; round++) {
      const data = await post<{ Page: { media: RawAnime[] } }>(
        `query ($ids: [Int]) { Page(perPage: 50) { media(id_in: $ids, type: ANIME) { id relations { edges { relationType(version: 2) node { ${RELATED_FIELDS} } } } } } }`,
        { ids: frontier },
      );
      const next: number[] = [];
      for (const m of data.Page.media) {
        for (const n of chainNeighbours(m)) {
          if (!found.has(n.id) && found.size < MAX_SEASONS) {
            found.set(n.id, seasonItemOf(n));
            next.push(n.id);
          }
        }
      }
      frontier = next;
    }
    return orderSeasons([...found.values()]);
  })();
  // Every anime of the series shares the answer, so opening another season asks nothing again.
  value.then(
    (items) => {
      for (const item of items) seriesCache.set(anilistNumber(item.id), { at: Date.now(), value });
    },
    () => {
      if (seriesCache.get(start.id)?.value === value) seriesCache.delete(start.id);
    },
  );
  seriesCache.set(start.id, { at: Date.now(), value });
  return value;
}

// ---------------------------------------------------------------------------
// The weekly calendar
// ---------------------------------------------------------------------------

export interface AiringSlot {
  /** Unix seconds. */
  airingAt: number;
  episode: number;
  /** App-wide id. */
  animeId: string;
  title: string;
  coverUrl: string;
  /** Planned episodes, when known. */
  episodes: number | null;
  format: string | null;
  isAdult: boolean;
  popularity: number;
}

const SCHEDULE_QUERY = `
query ($page: Int, $from: Int, $to: Int) {
  Page(page: $page, perPage: 50) {
    pageInfo { hasNextPage }
    airingSchedules(airingAt_greater: $from, airingAt_lesser: $to, sort: TIME) {
      airingAt episode
      media { id title { romaji english native } coverImage { large } episodes format isAdult popularity }
    }
  }
}`;

/** A week holds a few hundred episodes; this many pages of 50 is plenty. */
const MAX_SCHEDULE_PAGES = 8;

/** Every episode that airs between two times (unix seconds), in time order. */
export async function getAiringSchedule(fromSec: number, toSec: number): Promise<AiringSlot[]> {
  const out: AiringSlot[] = [];
  for (let page = 1; page <= MAX_SCHEDULE_PAGES; page++) {
    const data = await post<{
      Page: { pageInfo: { hasNextPage: boolean }; airingSchedules: { airingAt: number; episode: number; media: RawAnime | null }[] };
    }>(SCHEDULE_QUERY, { page, from: fromSec - 1, to: toSec });
    for (const s of data.Page.airingSchedules) {
      if (!s.media) continue;
      out.push({
        airingAt: s.airingAt,
        episode: s.episode,
        animeId: globalId(s.media.id),
        title: titleOf(s.media),
        coverUrl: s.media.coverImage?.large ?? '',
        episodes: s.media.episodes ?? null,
        format: s.media.format ?? null,
        isAdult: !!s.media.isAdult,
        popularity: s.media.popularity ?? 0,
      });
    }
    if (!data.Page.pageInfo.hasNextPage) break;
  }
  return out;
}

// ---------------------------------------------------------------------------
// The provider
// ---------------------------------------------------------------------------

const BATCH = 50;

export const anilistAnimeProvider: Provider = {
  id: ANIME_SOURCE_ID,
  name: 'AniList',
  description: 'Anime from AniList: airing times, episodes and where to watch them officially.',
  iconUrl: 'https://anilist.co/img/icons/favicon-32x32.png',
  kind: 'anime',
  anyLanguage: true,
  languages: [{ code: 'en', label: 'English' }],
  types: ['anime'],
  sorts: ['relevance', 'followedCount', 'rating', 'createdAt'],

  async search(opts: SearchOptions): Promise<Page<Manga>> {
    const limit = opts.limit ?? 20;
    const offset = opts.offset ?? 0;
    const sort: AnimeSort = opts.title ? 'SEARCH_MATCH' : (SORTS[opts.order ?? 'relevance'] ?? 'TRENDING_DESC');
    const f = opts.filters;
    const page = await browseAnime({
      search: opts.title,
      sort,
      genres: f?.genres,
      format: f?.format,
      status: ANIME_STATUS_FILTERS.some((s) => s.key === f?.status) ? (f!.status as AiringStatus) : undefined,
      year: f?.year,
      adult: opts.ratings.includes('pornographic'),
      page: Math.floor(offset / limit) + 1,
      perPage: limit,
    });
    // The registry adds the source to ids itself.
    const items = page.items.map((m) => ({ ...m, id: String(anilistNumber(m.id)) }));
    return { items, total: page.hasMore ? Math.max(page.total, offset + limit + 1) : offset + items.length, offset, limit };
  },

  async getManga(id: string): Promise<Manga> {
    const d = await getAnimeDetails(Number(id));
    return { ...d.manga, id };
  },

  async getMangaByIds(ids: string[]): Promise<Manga[]> {
    const out: Manga[] = [];
    for (let i = 0; i < ids.length; i += BATCH) {
      const part = ids.slice(i, i + BATCH).map(Number).filter(Number.isFinite);
      const data = await post<{ Page: { media: RawAnime[] } }>(
        `query ($ids: [Int]) { Page(perPage: ${BATCH}) { media(id_in: $ids, type: ANIME) { ${LIST_FIELDS} } } }`,
        { ids: part },
      );
      out.push(...data.Page.media.map(toManga));
    }
    return out;
  },

  async getChapters(manga: Manga): Promise<Chapter[]> {
    // The update check calls this only when a new episode aired, so the details are asked for fresh.
    return (await getAnimeDetails(Number(manga.id), true)).episodes;
  },

  async getChapterPages(): Promise<string[]> {
    throw new Error('Anime episodes are watched on the official streaming sites.');
  },

  async getStats(id: string) {
    const d = await getAnimeDetails(Number(id));
    return { rating: d.raw.averageScore != null ? d.raw.averageScore / 10 : null, follows: d.raw.popularity ?? null };
  },
};

/** For tests: forget kept details and the request line. */
export function _resetAnimeApi() {
  detailCache.clear();
  seriesCache.clear();
  line = Promise.resolve();
  lastAt = 0;
}
