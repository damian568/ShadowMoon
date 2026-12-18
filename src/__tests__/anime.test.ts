/**
 * Anime: AniList data turned into titles and episodes, the store's anime rules (Dropped, the planned episode count,
 * where you stopped, the start/finish days), how those sync, and the calendar's days and times.
 */
import {
  _resetAnimeApi,
  airedEpisodes,
  anilistAnimeProvider,
  cleanDescription,
  detailsFrom,
  episodesOf,
  chainNeighbours,
  getSeasons,
  orderSeasons,
  relatedAnimeOf,
  seasonItemOf,
  seasonOf,
  seasonToMark,
  sourceMangaOf,
  toManga,
  type RawAnime,
} from '../providers/anilistAnime';
import { countFilters, isAnimeId, offersLanguage } from '../providers/types';
import { progressOf, toLite } from '../store/library';
import { DEFAULT_SETTINGS, localDay, reducer, type Action, type LibraryEntry, type MangaLite, type State } from '../store/reducer';
import { entryFromSynced, mergeEntry, parseSynced, toSynced } from '../sync/merge';
import { sanitizeRemoteSettings } from '../sync/settingsSync';
import {
  addWeeks,
  clockOfSeconds,
  countdown,
  groupByWeekday,
  isValidDay,
  secondsOfClock,
  weekStart,
  weekdayOf,
} from '../utils/animeTime';
import { fakeManga, searchOpts } from './helpers';
import { saveSourceManga } from '../utils/sourceManga';

// library.tsx imports AsyncStorage, which has no native module under Jest.
jest.mock('@react-native-async-storage/async-storage', () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

const NOW = Date.UTC(2026, 11, 18, 12) / 1000; // a Friday, in seconds

const raw = (over: Partial<RawAnime> = {}): RawAnime => ({
  id: 101,
  title: { romaji: 'Kimetsu no Yaiba', english: 'Demon Slayer', native: '鬼滅の刃' },
  description: 'A boy<br>and his <i>sister</i> &amp; friends.',
  coverImage: { large: 'https://img/large.jpg', extraLarge: 'https://img/xl.jpg' },
  format: 'TV',
  status: 'RELEASING',
  episodes: 12,
  nextAiringEpisode: { airingAt: NOW + 3600, episode: 8 },
  isAdult: false,
  genres: ['Action'],
  studios: { nodes: [{ name: 'ufotable' }] },
  seasonYear: 2026,
  ...over,
});

describe('AniList anime -> titles and episodes', () => {
  it('counts the episodes that can be watched now', () => {
    expect(airedEpisodes(raw(), NOW)).toBe(7);
    expect(airedEpisodes(raw({ status: 'FINISHED', nextAiringEpisode: null }), NOW)).toBe(12);
    expect(airedEpisodes(raw({ status: 'NOT_YET_RELEASED', nextAiringEpisode: null }), NOW)).toBe(0);
    // Running, no next episode known: the schedule says what has aired.
    const schedule = { nodes: [{ airingAt: NOW - 100, episode: 3 }, { airingAt: NOW + 100, episode: 4 }] };
    expect(airedEpisodes(raw({ nextAiringEpisode: null, episodes: null, airingSchedule: schedule }), NOW)).toBe(3);
  });

  it('turns an anime into a title of type anime', () => {
    const m = toManga(raw());
    expect(m).toMatchObject({
      id: '101',
      title: 'Demon Slayer',
      altTitle: 'Kimetsu no Yaiba',
      type: 'anime',
      pubStatus: 'ongoing',
      year: 2026,
      contentRating: 'safe',
      authors: ['ufotable'],
      lastChapter: '12',
      coverUrl: 'https://img/large.jpg',
      coverUrlLarge: 'https://img/xl.jpg',
    });
    expect(m.description).toBe('A boy\nand his sister & friends.');
    expect(toManga(raw({ isAdult: true })).contentRating).toBe('pornographic');
    expect(toManga(raw({ title: { romaji: 'Only Romaji', english: null, native: null } })).title).toBe('Only Romaji');
  });

  it('changes latestUploadedChapter when a new episode airs, so the update check notices', () => {
    const before = toManga(raw()).latestUploadedChapter;
    const after = toManga(raw({ nextAiringEpisode: { airingAt: NOW + 7 * 86400, episode: 9 } })).latestUploadedChapter;
    expect(before).not.toBe(after);
  });

  it('makes one chapter per aired episode, with its name, official link and air time', () => {
    const eps = episodesOf(
      raw({
        streamingEpisodes: [
          { title: 'Episode 2 - The Trainer', url: 'https://www.crunchyroll.com/watch/ep2', site: 'Crunchyroll' },
          { title: 'Episode 10 - Later', url: 'https://www.crunchyroll.com/watch/ep10', site: 'Crunchyroll' },
        ],
        airingSchedule: { nodes: [{ airingAt: NOW - 86400 * 7, episode: 7 }] },
      }),
      NOW,
    );
    expect(eps.map((e) => e.key)).toEqual(['ep-1', 'ep-2', 'ep-3', 'ep-4', 'ep-5', 'ep-6', 'ep-7']);
    expect(eps[1]).toMatchObject({ chapter: '2', title: 'The Trainer', externalUrl: 'https://www.crunchyroll.com/watch/ep2', pages: 1 });
    expect(eps[0].externalUrl).toBeNull();
    expect(eps[6].readableAt).toBe(new Date((NOW - 86400 * 7) * 1000).toISOString());
  });

  it('lists only the official streams, once each, and the episodes still to air', () => {
    const d = detailsFrom(
      raw({
        externalLinks: [
          { site: 'Crunchyroll', url: 'https://crunchyroll.com/x', type: 'STREAMING' },
          { site: 'Crunchyroll', url: 'https://crunchyroll.com/x', type: 'STREAMING' },
          { site: 'Twitter', url: 'https://twitter.com/x', type: 'SOCIAL' },
          { site: 'Netflix', url: null, type: 'STREAMING' },
        ],
        airingSchedule: { nodes: [{ airingAt: NOW + 3600, episode: 8 }, { airingAt: NOW + 3600 + 7 * 86400, episode: 9 }] },
      }),
      NOW,
    );
    expect(d.manga.id).toBe('anilist:101');
    expect(d.streams.map((s) => s.site)).toEqual(['Crunchyroll']);
    expect(d.upcoming.map((u) => u.episode)).toEqual([8, 9]);
  });

  it('cleans AniList descriptions', () => {
    expect(cleanDescription('a<br><br><br><br>b &quot;c&quot; &#039;d&#039;')).toBe('a\n\nb "c" \'d\'');
    expect(cleanDescription(null)).toBe('');
  });

  it('names the anime seasons', () => {
    expect(seasonOf(new Date(2026, 0, 5))).toEqual({ season: 'WINTER', year: 2026 });
    expect(seasonOf(new Date(2026, 11, 18))).toEqual({ season: 'FALL', year: 2026 });
  });

  it('is a source for any chapter language, and tells anime ids apart', () => {
    expect(offersLanguage(anilistAnimeProvider, 'es')).toBe(true);
    expect(isAnimeId('anilist:101')).toBe(true);
    expect(isAnimeId('mangaread:anilist')).toBe(false);
  });
});

describe('AniList requests', () => {
  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
    jest.useRealTimers();
  });

  function answer(data: unknown, status = 200) {
    const fn = jest.fn(async (_url: string, init?: RequestInit) => {
      void init;
      return { status, ok: status === 200, json: async () => ({ data }), headers: { get: () => null } } as unknown as Response;
    });
    globalThis.fetch = fn as unknown as typeof fetch;
    return fn;
  }

  beforeEach(() => _resetAnimeApi());

  it('searches by title, leaving 18+ anime out unless mature titles are on', async () => {
    const fetchMock = answer({ Page: { pageInfo: { total: 1, hasNextPage: false }, media: [raw()] } });
    const page = await anilistAnimeProvider.search(searchOpts({ title: 'demon', ratings: ['safe', 'suggestive'], limit: 20 }));
    expect(page.items.map((m) => m.id)).toEqual(['101']); // the registry adds "anilist:"
    expect(page.total).toBe(1);
    const sent = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
    expect(sent.variables).toMatchObject({ search: 'demon', sort: ['SEARCH_MATCH'], isAdult: false, page: 1, perPage: 20 });
  });

  it('browses by popularity when there is no title, and pages by offset', async () => {
    const fetchMock = answer({ Page: { pageInfo: { total: 500, hasNextPage: true }, media: [raw()] } });
    await anilistAnimeProvider.search(searchOpts({ order: 'followedCount', offset: 40, limit: 20 }));
    const sent = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
    expect(sent.variables).toMatchObject({ sort: ['POPULARITY_DESC'], page: 3 });
    expect(sent.variables.isAdult).toBeUndefined();
  });

  it('filters by genres, format, airing status and year', async () => {
    const fetchMock = answer({ Page: { pageInfo: { total: 3, hasNextPage: false }, media: [raw()] } });
    await anilistAnimeProvider.search(
      searchOpts({ title: 'demon', limit: 20, filters: { genres: ['Action', 'Romance'], format: 'MOVIE', status: 'FINISHED', year: 2020 } }),
    );
    const sent = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
    expect(sent.variables).toMatchObject({ genres: ['Action', 'Romance'], format: 'MOVIE', status: 'FINISHED', year: '2020%' });
    expect(sent.query).toContain('genre_in: $genres');
    expect(sent.query).toContain('startDate_like: $year');
  });

  it('sends no filter it was not given, and ignores an unknown airing status', async () => {
    const fetchMock = answer({ Page: { pageInfo: { total: 0, hasNextPage: false }, media: [] } });
    await anilistAnimeProvider.search(searchOpts({ filters: { genres: [], status: 'SOMETHING' } }));
    const sent = JSON.parse(String(fetchMock.mock.calls[0][1]?.body)).variables;
    expect(sent.genres).toBeUndefined();
    expect(sent.status).toBeUndefined();
    expect(sent.format).toBeUndefined();
    expect(sent.year).toBeUndefined();
  });

  it('counts the chosen filters', () => {
    expect(countFilters(undefined)).toBe(0);
    expect(countFilters({ genres: ['Action', 'Drama'], year: 2024 })).toBe(3);
  });

  it('reports AniList errors clearly', async () => {
    globalThis.fetch = jest.fn(async () => ({
      status: 404,
      ok: false,
      json: async () => ({ errors: [{ message: 'Not Found.' }] }),
      headers: { get: () => null },
    })) as unknown as typeof fetch;
    await expect(anilistAnimeProvider.getManga('9')).rejects.toThrow('AniList: Not Found.');
  });

  it('looks up many anime at once for the update check', async () => {
    const fetchMock = answer({ Page: { media: [raw({ id: 1 }), raw({ id: 2 })] } });
    const found = await anilistAnimeProvider.getMangaByIds!(['1', '2']);
    expect(found.map((m) => m.id)).toEqual(['1', '2']);
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body)).variables).toEqual({ ids: [1, 2] });
  });
});

// ---------------------------------------------------------------------------
// The store
// ---------------------------------------------------------------------------

const show: MangaLite = { id: 'anilist:101', title: 'Demon Slayer', coverUrl: '', type: 'anime', episodes: 3 };
const comic: MangaLite = { id: 'mangaread:solo', title: 'Solo', coverUrl: '', type: 'manhwa' };
const fresh = (): State => ({ hydrated: true, entries: {}, settings: DEFAULT_SETTINGS, lastUpdateCheck: null });
const run = (state: State, ...actions: Action[]) => actions.reduce(reducer, state);
const today = () => localDay(Date.now());

describe('anime in the library', () => {
  it('has a Dropped list; watching an episode of a dropped anime puts it back in Watching', () => {
    let s = run(fresh(), { type: 'setStatus', manga: show, status: 'dropped' });
    expect(s.entries[show.id].status).toBe('dropped');
    s = run(s, { type: 'setRead', manga: show, keys: ['ep-1'], read: true });
    expect(s.entries[show.id].status).toBe('reading');
  });

  it('is Completed only when every planned episode is watched, not just the ones out so far', () => {
    // 12 planned, 3 out so far, all 3 watched: still Watching.
    const running: MangaLite = { ...show, episodes: 12 };
    let s = run(fresh(), { type: 'setStatus', manga: running, status: 'reading' });
    s = { ...s, entries: { ...s.entries, [show.id]: { ...s.entries[show.id], totalChapters: 3 } } };
    s = run(s, { type: 'setRead', manga: running, keys: ['ep-1', 'ep-2', 'ep-3'], read: true });
    expect(s.entries[show.id].status).toBe('reading');
    // A 3-episode anime with all 3 watched: Completed.
    s = run(s, { type: 'setRead', manga: { ...show, episodes: 3 }, keys: ['ep-1', 'ep-2', 'ep-3'], read: true });
    expect(s.entries[show.id].status).toBe('completed');
  });

  it('counts progress against all planned episodes', () => {
    const e = { ...run(fresh(), { type: 'setRead', manga: { ...show, episodes: 12 }, keys: ['ep-1', 'ep-2', 'ep-3'], read: true }).entries[show.id], totalChapters: 7 };
    expect(progressOf(e)).toEqual({ read: 3, total: 12, percent: 25 });
  });

  it('keeps the planned episode count from the title', () => {
    expect(toLite(toManga(raw())).episodes).toBe(12);
    expect(toLite(toManga(raw({ episodes: null }))).episodes).toBeUndefined();
  });

  it('fills in the day you started and the day you finished', () => {
    let s = run(fresh(), { type: 'setStatus', manga: show, status: 'later' });
    expect(s.entries[show.id].startedOn).toBeUndefined(); // planned is not started
    s = run(s, { type: 'setRead', manga: show, keys: ['ep-1'], read: true });
    expect(s.entries[show.id].startedOn).toBe(today());
    expect(s.entries[show.id].finishedOn).toBeUndefined();
    s = run(s, { type: 'setRead', manga: show, keys: ['ep-2', 'ep-3'], read: true });
    expect(s.entries[show.id].status).toBe('completed');
    expect(s.entries[show.id].finishedOn).toBe(today());
    expect(s.entries[show.id].datesAt).toBeGreaterThan(0);
  });

  it('clears the finish day when a completed anime is watched again, and never overwrites days set by hand', () => {
    let s = run(fresh(), { type: 'setWatchDates', manga: show, startedOn: '2024-01-02', finishedOn: null, now: 5 });
    s = run(s, { type: 'setStatus', manga: show, status: 'completed' });
    expect(s.entries[show.id].startedOn).toBe('2024-01-02');
    expect(s.entries[show.id].finishedOn).toBe(today());
    s = run(s, { type: 'setStatus', manga: show, status: 'reading' });
    expect(s.entries[show.id].finishedOn).toBeUndefined();
    expect(s.entries[show.id].startedOn).toBe('2024-01-02');
  });

  it('does not give manga dates', () => {
    const s = run(fresh(), { type: 'setStatus', manga: comic, status: 'completed' });
    expect(s.entries[comic.id].startedOn).toBeUndefined();
    expect(s.entries[comic.id].datesAt).toBeUndefined();
  });

  it('saves where you stopped, and forgets it once that episode is watched', () => {
    let s = run(fresh(), { type: 'setResume', manga: show, key: 'ep-2', seconds: 754.4, now: 100 });
    expect(s.entries[show.id].resume).toEqual({ key: 'ep-2', seconds: 754, at: 100 });
    expect(s.entries[show.id]).toMatchObject({ status: 'reading', lastChapterKey: 'ep-2', lastChapterLabel: 'Ep. 2' });
    s = run(s, { type: 'setRead', manga: show, keys: ['ep-1'], read: true });
    expect(s.entries[show.id].resume?.key).toBe('ep-2');
    s = run(s, { type: 'setRead', manga: show, keys: ['ep-1', 'ep-2'], read: true });
    expect(s.entries[show.id].resume?.key).toBeNull();
  });

  it('labels anime progress with episodes', () => {
    const s = run(fresh(), { type: 'setStatus', manga: show, status: 'reading' }, {
      type: 'syncChapters',
      manga: show,
      chapters: episodesOf(raw({ status: 'FINISHED', nextAiringEpisode: null, episodes: 3 }), NOW),
    });
    expect(s.entries[show.id].latestChapterLabel).toBe('Ep. 3');
  });
});

describe('anime sync', () => {
  const entry = (over: Partial<LibraryEntry> = {}): LibraryEntry => ({
    ...show,
    favorite: false,
    status: 'reading',
    readChapters: [],
    totalChapters: 0,
    newChapters: 0,
    addedAt: 1,
    ...over,
  });

  it('writes the anime fields only when they are set, so manga documents do not change', () => {
    expect(Object.keys(toSynced(entry()))).not.toContain('resume');
    expect(Object.keys(toSynced(entry()))).not.toContain('datesAt');
    const synced = toSynced(entry({ resume: { key: 'ep-2', seconds: 60, at: 5 }, startedOn: '2026-12-01', datesAt: 6 }));
    expect(synced).toMatchObject({ resume: { key: 'ep-2', seconds: 60, at: 5 }, startedOn: '2026-12-01', finishedOn: null, datesAt: 6 });
  });

  it('reads them back from the cloud, ignoring broken values', () => {
    const doc = { ...toSynced(entry({ status: 'dropped', type: 'anime' })), resume: { key: 'ep-4', seconds: 12, at: 9 }, startedOn: '2026-1-1', finishedOn: '2026-12-02', datesAt: 3 };
    const parsed = parseSynced(doc)!;
    expect(parsed.status).toBe('dropped');
    expect(parsed.type).toBe('anime');
    expect(parsed.resume).toEqual({ key: 'ep-4', seconds: 12, at: 9 });
    expect(parsed.startedOn).toBeNull();
    expect(parsed.finishedOn).toBe('2026-12-02');
    expect(parseSynced({ ...doc, resume: { key: 'ep-1', seconds: 5 } })!.resume).toBeUndefined(); // no time
    expect(entryFromSynced(parsed)).toMatchObject({ resume: { key: 'ep-4' }, finishedOn: '2026-12-02', datesAt: 3 });
  });

  it('keeps the newer spot and the newer days', () => {
    const local = entry({ resume: { key: 'ep-2', seconds: 10, at: 50 }, startedOn: '2026-12-01', datesAt: 50 });
    const older = toSynced(entry({ resume: { key: 'ep-1', seconds: 99, at: 40 }, startedOn: '2025-01-01', datesAt: 40 }));
    expect(mergeEntry(local, older)).toMatchObject({ resume: { key: 'ep-2' }, startedOn: '2026-12-01' });
    const newer = toSynced(entry({ resume: { key: null, seconds: 0, at: 60 }, startedOn: '2026-11-30', finishedOn: '2026-12-10', datesAt: 60 }));
    expect(mergeEntry(local, newer)).toMatchObject({ resume: { key: null }, startedOn: '2026-11-30', finishedOn: '2026-12-10', datesAt: 60 });
  });

  it('accepts Anime as the synced "I read" choice', () => {
    const doc = { values: { contentKind: 'anime' }, at: { contentKind: 10 } };
    expect(sanitizeRemoteSettings(doc)).toEqual(doc);
  });
});

// ---------------------------------------------------------------------------
// Calendar days and times
// ---------------------------------------------------------------------------

describe('anime calendar times', () => {
  it('starts weeks on Monday at midnight', () => {
    const friday = new Date(2026, 11, 18, 15, 30).getTime();
    const start = new Date(weekStart(friday));
    expect([start.getFullYear(), start.getMonth(), start.getDate(), start.getHours()]).toEqual([2026, 11, 14, 0]);
    const sunday = new Date(2026, 11, 20, 23).getTime();
    expect(weekStart(sunday)).toBe(start.getTime());
    expect(new Date(addWeeks(start.getTime(), 1)).getDate()).toBe(21);
  });

  it('puts each episode on its weekday, Monday first', () => {
    const at = (d: number, h: number) => new Date(2026, 11, d, h).getTime() / 1000;
    const days = groupByWeekday([{ airingAt: at(14, 9) }, { airingAt: at(20, 22) }, { airingAt: at(18, 1) }, { airingAt: at(18, 2) }]);
    expect(days.map((d) => d.length)).toEqual([1, 0, 0, 0, 2, 0, 1]);
    expect(weekdayOf(at(20, 22))).toBe(6);
  });

  it('counts down to an episode', () => {
    const now = 1_000_000_000_000;
    expect(countdown(now / 1000 + 2 * 86400 + 4 * 3600, now)).toBe('in 2d 4h');
    expect(countdown(now / 1000 + 35 * 60, now)).toBe('in 35m');
    expect(countdown(now / 1000 - 3 * 3600, now)).toBe('3h 0m ago');
    expect(countdown(now / 1000 + 10, now)).toBe('now');
  });

  it('reads and writes the time you stopped at', () => {
    expect(clockOfSeconds(754)).toBe('12:34');
    expect(clockOfSeconds(3723)).toBe('1:02:03');
    expect(secondsOfClock('12:34')).toBe(754);
    expect(secondsOfClock('1:02:03')).toBe(3723);
    expect(secondsOfClock('12')).toBe(720);
    expect(secondsOfClock('12:75')).toBeNull();
    expect(secondsOfClock('abc')).toBeNull();
  });

  it('checks days', () => {
    expect(isValidDay('2026-12-18')).toBe(true);
    expect(isValidDay('2026-02-30')).toBe(false);
    expect(isValidDay('18/12/2026')).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// The manga an anime is based on
// ---------------------------------------------------------------------------

describe('the manga an anime is based on', () => {
  const related = (relationType: string, over: Record<string, unknown> = {}) => ({
    relationType,
    node: {
      id: 87216,
      type: 'MANGA' as const,
      format: 'MANGA',
      title: { romaji: 'Kimetsu no Yaiba', english: 'Demon Slayer: Kimetsu no Yaiba', native: '鬼滅の刃' },
      synonyms: ['KnY'],
      coverImage: { large: 'https://img/manga.jpg' },
      countryOfOrigin: 'JP',
      ...over,
    },
  });

  it('is the related manga AniList calls the source; light novels and other anime are not', () => {
    const source = sourceMangaOf({
      relations: {
        edges: [
          related('SEQUEL', { type: 'ANIME', format: 'TV', id: 1 }),
          related('SOURCE', { format: 'NOVEL', id: 2 }),
          related('ADAPTATION', { id: 3 }),
          related('SOURCE', { id: 4, countryOfOrigin: 'KR' }),
        ],
      },
    });
    expect(source).toMatchObject({ anilistId: 4, title: 'Demon Slayer: Kimetsu no Yaiba', kindLabel: 'Manhwa', coverUrl: 'https://img/manga.jpg' });
    expect(source?.names).toEqual(['Demon Slayer: Kimetsu no Yaiba', 'Kimetsu no Yaiba', '鬼滅の刃', 'KnY']);
  });

  it('falls back to an adaptation, and is null for an original anime', () => {
    expect(sourceMangaOf({ relations: { edges: [related('ADAPTATION', { id: 3 })] } })?.anilistId).toBe(3);
    expect(sourceMangaOf({ relations: { edges: [related('SOURCE', { format: 'NOVEL' })] } })).toBeNull();
    expect(sourceMangaOf({})).toBeNull();
  });

  const source = { anilistId: 1, title: 'Solo Leveling', names: ['Solo Leveling', 'Na Honjaman Level Up'], coverUrl: '', kindLabel: 'Manhwa' };
  const found = { providerId: 'asura', providerName: 'Asura', manga: fakeManga('asura:solo', { title: 'Solo Leveling', type: 'manhwa' }) };

  it('saves it to For later in the manga library, asking the chosen source first', async () => {
    const setStatus = jest.fn();
    const find = jest.fn(async () => found);
    const r = await saveSourceManga(source, { entries: {}, settings: { ...DEFAULT_SETTINGS, provider: 'asura' }, setStatus, find });
    expect(r.status).toBe('saved');
    expect(setStatus).toHaveBeenCalledWith(expect.objectContaining({ id: 'asura:solo', title: 'Solo Leveling' }), 'later');
    expect(find).toHaveBeenCalledWith(source.names, expect.objectContaining({ prefer: 'asura', showMature: false }));
  });

  it('leaves a series that is already in the manga library alone (any source, any list)', async () => {
    const reading = run(fresh(), { type: 'setStatus', manga: { id: 'mangaread:solo-leveling', title: 'Solo Leveling', coverUrl: '', type: 'manhwa' }, status: 'reading' });
    const setStatus = jest.fn();
    const find = jest.fn(async () => found);
    const r = await saveSourceManga(source, { entries: reading.entries, settings: DEFAULT_SETTINGS, setStatus, find });
    expect(r.status).toBe('already');
    expect(find).not.toHaveBeenCalled();
    expect(setStatus).not.toHaveBeenCalled();
  });

  it('does not count an anime with the same name as the manga being in the library', async () => {
    const anime = run(fresh(), { type: 'setStatus', manga: { id: 'anilist:5', title: 'Solo Leveling', coverUrl: '', type: 'anime' }, status: 'completed' });
    const r = await saveSourceManga(source, { entries: anime.entries, settings: DEFAULT_SETTINGS, setStatus: jest.fn(), find: jest.fn(async () => found) });
    expect(r.status).toBe('saved');
  });

  it('says so when no manga source has it', async () => {
    const setStatus = jest.fn();
    const r = await saveSourceManga(source, { entries: {}, settings: DEFAULT_SETTINGS, setStatus, find: jest.fn(async () => null) });
    expect(r.status).toBe('notFound');
    expect(setStatus).not.toHaveBeenCalled();
  });

  it('is on by default and synced with the account', () => {
    expect(DEFAULT_SETTINGS.saveSourceManga).toBe(true);
    const doc = { values: { saveSourceManga: false }, at: { saveSourceManga: 7 } };
    expect(sanitizeRemoteSettings(doc)).toEqual(doc);
  });
});

// ---------------------------------------------------------------------------
// The other seasons
// ---------------------------------------------------------------------------

describe('the seasons of a series', () => {
  const node = (id: number, year: number | null, over: Record<string, unknown> = {}) => ({
    id,
    type: 'ANIME' as const,
    format: 'TV',
    title: { romaji: `Season ${id}`, english: null, native: null },
    coverImage: { large: `https://img/${id}.jpg` },
    startDate: { year, month: year ? 4 : null, day: year ? 1 : null },
    seasonYear: year,
    episodes: 12,
    status: 'FINISHED' as const,
    isAdult: false,
    ...over,
  });
  const edge = (relationType: string, n: ReturnType<typeof node>) => ({ relationType, node: n });

  it('follows only the season before and after, not spin-offs or the manga', () => {
    const relations = {
      edges: [
        edge('SEQUEL', node(2, 2021)),
        edge('PREQUEL', node(0, 2019)),
        edge('SIDE_STORY', node(9, 2020)),
        edge('SOURCE', node(50, 2015, { type: 'MANGA', format: 'MANGA' })),
      ],
    };
    expect(chainNeighbours({ relations }).map((n) => n.id)).toEqual([2, 0]);
    expect(relatedAnimeOf({ relations }).map((r) => [r.relation, r.item.id])).toEqual([['SIDE_STORY', 'anilist:9']]);
  });

  it('orders seasons by when they came out, announced ones last', () => {
    const items = [node(3, null), node(2, 2021), node(1, 2019, { startDate: { year: 2019, month: 10, day: 2 } }), node(4, 2019)].map(seasonItemOf);
    expect(orderSeasons(items).map((i) => i.id)).toEqual(['anilist:4', 'anilist:1', 'anilist:2', 'anilist:3']);
    expect(items[1]).toMatchObject({ title: 'Season 2', year: 2021, format: 'TV', episodes: 12, coverUrl: 'https://img/2.jpg' });
  });

  it('walks the whole series a step at a time, asking for the new seasons of each step at once', async () => {
    _resetAnimeApi();
    const realFetch = globalThis.fetch;
    // 1 <-> 2 <-> 3 <-> 4 (a movie), and 2 also has a side story that must not be followed.
    const links: Record<number, ReturnType<typeof edge>[]> = {
      2: [edge('PREQUEL', node(1, 2019)), edge('SEQUEL', node(3, 2023)), edge('SIDE_STORY', node(8, 2022))],
      3: [edge('PREQUEL', node(2, 2021)), edge('SEQUEL', node(4, 2024, { format: 'MOVIE', episodes: 1 }))],
      4: [edge('PREQUEL', node(3, 2023))],
    };
    const asked: number[][] = [];
    globalThis.fetch = jest.fn(async (_url: string, init?: RequestInit) => {
      const ids: number[] = JSON.parse(String(init?.body)).variables.ids;
      asked.push(ids);
      const media = ids.map((id) => ({ id, relations: { edges: links[id] ?? [] } }));
      return { status: 200, ok: true, json: async () => ({ data: { Page: { media } } }), headers: { get: () => null } } as unknown as Response;
    }) as unknown as typeof fetch;
    try {
      // Opened on season 1: it only knows season 2.
      const start = { ...raw({ id: 1, startDate: { year: 2019, month: 4, day: 1 } }), relations: { edges: [edge('SEQUEL', node(2, 2021))] } };
      const seasons = await getSeasons({ raw: start });
      expect(seasons.map((s) => s.id)).toEqual(['anilist:1', 'anilist:2', 'anilist:3', 'anilist:4']);
      expect(seasons[3].format).toBe('MOVIE');
      expect(asked).toEqual([[2], [3], [4]]);
      // Every season of the series shares the answer: opening season 3 asks nothing new.
      await getSeasons({ raw: { ...raw({ id: 3 }), relations: { edges: [] } } });
      expect(asked).toHaveLength(3);
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});

// ---------------------------------------------------------------------------
// Ticking seasons already watched
// ---------------------------------------------------------------------------

describe('ticking the seasons you have already watched', () => {
  const season = (over: Partial<MangaLite> = {}): MangaLite => ({ id: 'anilist:2', title: 'Season 2', coverUrl: '', type: 'anime', episodes: 3, ...over });
  const keys = ['ep-1', 'ep-2', 'ep-3'];

  it('marks every episode and puts it in Completed, without filling in your dates', () => {
    const s = run(fresh(), { type: 'setSeasonWatched', manga: season(), keys, watched: true, now: 10 });
    const e = s.entries['anilist:2'];
    expect(e.status).toBe('completed');
    expect(e.readChapters.sort()).toEqual(keys);
    expect(e.startedOn).toBeUndefined();
    expect(e.finishedOn).toBeUndefined();
  });

  it('puts a season that still airs in Watching', () => {
    const s = run(fresh(), { type: 'setSeasonWatched', manga: season({ episodes: 12 }), keys, watched: true, now: 10 });
    expect(s.entries['anilist:2'].status).toBe('reading');
  });

  it('clears an unticked season: no episodes, no list', () => {
    let s = run(fresh(), { type: 'setSeasonWatched', manga: season(), keys, watched: true, now: 10 });
    s = run(s, { type: 'setSeasonWatched', manga: season(), keys, watched: false, now: 20 });
    expect(s.entries['anilist:2'].status).toBeNull();
    expect(s.entries['anilist:2'].readChapters).toEqual([]);
    expect(s.entries['anilist:2'].readLog).toMatchObject({ 'ep-1': -20 }); // the unticking syncs to other phones too
  });

  const item = (over: Record<string, unknown> = {}) =>
    seasonItemOf({ id: 7, type: 'ANIME', format: 'TV', title: { romaji: 'S7', english: null, native: null }, status: 'FINISHED', episodes: 4, ...over });

  it('knows the episodes of a finished season without asking AniList', async () => {
    const realFetch = globalThis.fetch;
    globalThis.fetch = jest.fn() as unknown as typeof fetch;
    try {
      const mark = await seasonToMark(item());
      expect(mark?.keys).toEqual(['ep-1', 'ep-2', 'ep-3', 'ep-4']);
      expect(mark?.lite).toMatchObject({ id: 'anilist:7', type: 'anime', episodes: 4, pubStatus: 'completed' });
      expect(globalThis.fetch).not.toHaveBeenCalled();
      expect(await seasonToMark(item({ status: 'NOT_YET_RELEASED' }))).toBeNull();
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  it('asks AniList how many episodes are out for a season that still airs', async () => {
    _resetAnimeApi();
    const realFetch = globalThis.fetch;
    const media = raw({ id: 7, episodes: 12, nextAiringEpisode: { airingAt: Date.now() / 1000 + 3600, episode: 6 } });
    globalThis.fetch = jest.fn(async () => ({ status: 200, ok: true, json: async () => ({ data: { Media: media } }), headers: { get: () => null } })) as unknown as typeof fetch;
    try {
      const mark = await seasonToMark(item({ status: 'RELEASING', episodes: 12 }));
      expect(mark?.keys).toEqual(['ep-1', 'ep-2', 'ep-3', 'ep-4', 'ep-5']);
      expect(mark?.lite.episodes).toBe(12);
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});
