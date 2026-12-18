/**
 * Tests for the provider registry (src/providers/index.ts). The real providers are replaced with fakes,
 * so these tests exercise only the registry's own logic: ids, multi-source search and type look-ups.
 */
import {
  _cacheSizes,
  _clearChapterCaches,
  DEFAULT_NOVEL_PROVIDER_ID,
  DEFAULT_PROVIDER_ID,
  findMangaByNames,
  findOnOtherSources,
  getChapterPages,
  getChapterText,
  getChaptersCached,
  getManga,
  getMangaByIds,
  getMangaCached,
  getProvider,
  hasLargeImages,
  kindOfId,
  listProviders,
  makeId,
  primeChapterCache,
  registerProvider,
  releaseMemory,
  searchAll,
  searchManga,
  splitId,
  usableProviderId,
  visibleProviders,
} from '../providers';
import type { Manga, Provider } from '../providers/types';
import { fakeManga, fakeProvider, pageOf, searchOpts } from './helpers';
import { _resetForeground } from '../utils/foreground';

// jest.mock calls are hoisted above the imports. A mock factory can't use imported values, so it
// builds its fake with require().
/* eslint-disable @typescript-eslint/no-require-imports */
jest.mock('../providers/mangadex', () => ({ mangadexProvider: require('./helpers').fakeProvider('mangadex') }));
jest.mock('../providers/mangaread', () => ({ mangareadProvider: require('./helpers').fakeProvider('mangaread') }));
jest.mock('../providers/vortex', () => ({ vortexProvider: require('./helpers').fakeProvider('vortex') }));
jest.mock('../providers/asura', () => ({ asuraProvider: require('./helpers').fakeProvider('asura') }));
jest.mock('../providers/mgeko', () => ({ mgekoProvider: require('./helpers').fakeProvider('mgeko') }));
jest.mock('../providers/manga18club', () => ({ manga18clubProvider: require('./helpers').fakeProvider('manga18club', { adult: true }) }));
jest.mock('../providers/manhwa18', () => ({ manhwa18Provider: require('./helpers').fakeProvider('manhwa18', { adult: true }) }));
jest.mock('../providers/rinko', () => ({ rinkoProvider: require('./helpers').fakeProvider('rinko') }));
jest.mock('../providers/rinkonovels', () => ({ rinkoNovelsProvider: require('./helpers').fakeProvider('rinkonovels', { kind: 'novel' }) }));
jest.mock('../providers/novelbin', () => ({ novelbinProvider: require('./helpers').fakeProvider('novelbin', { kind: 'novel' }) }));
jest.mock('../providers/readnovelfull', () => ({ readnovelfullProvider: require('./helpers').fakeProvider('readnovelfull', { kind: 'novel' }) }));
jest.mock('../providers/freewebnovel', () => ({ freewebnovelProvider: require('./helpers').fakeProvider('freewebnovel', { kind: 'novel' }) }));
jest.mock('../providers/manhuaplus', () => ({ manhuaplusProvider: require('./helpers').fakeProvider('manhuaplus') }));
jest.mock('../providers/tcbscans', () => ({ tcbscansProvider: require('./helpers').fakeProvider('tcbscans') }));
jest.mock('../providers/anilistAnime', () => ({ anilistAnimeProvider: require('./helpers').fakeProvider('anilist', { kind: 'anime', anyLanguage: true }) }));
jest.mock('../providers/themesia', () => ({
  kingofshojoProvider: require('./helpers').fakeProvider('kingofshojo'),
  arenascanProvider: require('./helpers').fakeProvider('arenascan'),
  thunderscansProvider: require('./helpers').fakeProvider('thunderscans'),
  rokariProvider: require('./helpers').fakeProvider('rokari'),
  hentai20Provider: require('./helpers').fakeProvider('hentai20', { adult: true }),
}));
/* eslint-enable @typescript-eslint/no-require-imports */

const provider = (id: string) => listProviders().find((p) => p.id === id)!;
const search = (id: string) => provider(id).search as jest.Mock;
const getMangaMock = (id: string) => provider(id).getManga as jest.Mock;

beforeEach(() => {
  // Every provider returns nothing unless a test says otherwise.
  for (const p of listProviders()) {
    (p.search as jest.Mock).mockReset().mockImplementation(async (o) => pageOf([], 0, o.offset ?? 0));
    (p.getManga as jest.Mock).mockReset().mockImplementation(async (id: string) => fakeManga(id));
  }
});

const m = (id: string, over: Partial<Manga> = {}) => fakeManga(id, over);
const ids = (items: Manga[]) => items.map((x) => x.id);

// --- 18+ sources -------------------------------------------------------------

describe('18+ sources', () => {
  const adultIds = ['hentai20', 'manhwa18', 'manga18club'];

  it('are left out of the visible sources while mature titles are off, and shown when on', () => {
    const off = visibleProviders(false).map((p) => p.id);
    const on = visibleProviders(true).map((p) => p.id);
    for (const id of adultIds) {
      expect(off).not.toContain(id);
      expect(on).toContain(id);
    }
    expect(off).toContain('mangadex');
  });

  it('make a chosen 18+ source fall back to the default one while mature titles are off', () => {
    expect(usableProviderId('hentai20', false)).toBe('mangadex');
    expect(usableProviderId('hentai20', true)).toBe('hentai20');
    expect(usableProviderId('mangaread', false)).toBe('mangaread');
    expect(usableProviderId(undefined, false)).toBe('mangadex');
  });

  it('are not asked at all by a search across all sources unless mature titles are allowed', async () => {
    await searchAll(searchOpts({ title: 'x', ratings: ['safe', 'suggestive'] }));
    for (const id of adultIds) expect(search(id)).not.toHaveBeenCalled();
    expect(search('mangadex')).toHaveBeenCalled();
    await searchAll(searchOpts({ title: 'x' })); // all ratings, including adult
    for (const id of adultIds) expect(search(id)).toHaveBeenCalled();
  });
});

// --- ids ---------------------------------------------------------------------

describe('ids', () => {
  it('keeps the default provider\'s ids bare (so libraries saved before multi-source still work)', () => {
    expect(DEFAULT_PROVIDER_ID).toBe('mangadex');
    expect(makeId('mangadex', 'abc')).toBe('abc');
  });

  it('prefixes every other provider\'s ids', () => {
    expect(makeId('mangaread', 'solo')).toBe('mangaread:solo');
  });

  it('splits an app id back into provider and raw id', () => {
    expect(splitId('mangaread:solo')).toMatchObject({ rawId: 'solo', provider: { id: 'mangaread' } });
    expect(splitId('1234-uuid')).toMatchObject({ rawId: '1234-uuid', provider: { id: 'mangadex' } });
  });

  it('keeps colons that belong to the raw id and falls back to the default provider for unknown prefixes', () => {
    expect(splitId("vortex:the-hero's:ballad").rawId).toBe("the-hero's:ballad");
    expect(splitId('nope:thing')).toMatchObject({ rawId: 'nope:thing', provider: { id: 'mangadex' } });
  });

  it('getProvider falls back to the default for unknown or missing ids', () => {
    expect(getProvider('vortex').id).toBe('vortex');
    expect(getProvider('does-not-exist').id).toBe('mangadex');
    expect(getProvider(undefined).id).toBe('mangadex');
  });
});

describe('registerProvider', () => {
  it('adds a provider', () => {
    registerProvider(fakeProvider('extra'));
    expect(listProviders().some((p) => p.id === 'extra')).toBe(true);
    expect(makeId('extra', 'x')).toBe('extra:x');
  });

  it('rejects a duplicate id', () => {
    expect(() => registerProvider(fakeProvider('mangaread'))).toThrow('already registered');
  });

  it('rejects an id containing ":"', () => {
    expect(() => registerProvider(fakeProvider('bad:id'))).toThrow('must not contain ":"');
  });
});

// --- single-source calls -----------------------------------------------------------

describe('searchManga', () => {
  it('gives each result an app-wide id', async () => {
    search('mangaread').mockResolvedValue(pageOf([m('solo')]));
    const page = await searchManga({ ...searchOpts(), provider: 'mangaread' });
    expect(ids(page.items)).toEqual(['mangaread:solo']);
  });

  it('uses the default provider when none is named', async () => {
    search('mangadex').mockResolvedValue(pageOf([m('uuid-1')]));
    expect(ids((await searchManga(searchOpts())).items)).toEqual(['uuid-1']);
  });
});

describe('getManga', () => {
  it('routes by id prefix and re-attaches the app-wide id', async () => {
    getMangaMock('vortex').mockResolvedValue(m('the-hero'));
    const manga = await getManga('vortex:the-hero');
    expect(getMangaMock('vortex')).toHaveBeenCalledWith('the-hero');
    expect(manga.id).toBe('vortex:the-hero');
  });

  it('getMangaCached reuses a recent result unless forced', async () => {
    getMangaMock('asura').mockResolvedValue(m('cached-one'));
    await getMangaCached('asura:cached-one');
    await getMangaCached('asura:cached-one');
    expect(getMangaMock('asura')).toHaveBeenCalledTimes(1);
    await getMangaCached('asura:cached-one', true);
    expect(getMangaMock('asura')).toHaveBeenCalledTimes(2);
  });
});

describe('getChaptersCached', () => {
  it('caches chapters per title and language', async () => {
    const getChapters = provider('mangaread').getChapters as jest.Mock;
    getChapters.mockReset().mockResolvedValue([]);
    const manga = m('mangaread:chap-cache');
    await getChaptersCached(manga, 'en');
    await getChaptersCached(manga, 'en');
    await getChaptersCached(manga, 'fr');
    expect(getChapters).toHaveBeenCalledTimes(2);
    expect(getChapters).toHaveBeenCalledWith(expect.objectContaining({ id: 'chap-cache' }), 'en'); // raw id is passed on
  });
});

describe('hasLargeImages', () => {
  it('follows the source of the title', () => {
    (provider('vortex') as Provider).largeImages = true;
    try {
      expect(hasLargeImages('vortex:abc')).toBe(true);
      expect(hasLargeImages('mangaread:abc')).toBe(false);
      expect(hasLargeImages('abc')).toBe(false); // MangaDex ids have no prefix
    } finally {
      delete (provider('vortex') as Provider).largeImages;
    }
  });
});

describe('getMangaByIds', () => {
  it('looks titles up per provider and skips ones that fail', async () => {
    getMangaMock('mangaread').mockImplementation(async (id: string) => {
      if (id === 'gone') throw new Error('404');
      return m(id);
    });
    const found = await getMangaByIds(['mangaread:here', 'mangaread:gone']);
    expect(ids(found)).toEqual(['mangaread:here']);
  });

  it('uses a provider\'s batch lookup when it has one', async () => {
    const batch = jest.fn(async (list: string[]) => list.map((x) => m(x)));
    (provider('mangadex') as Provider).getMangaByIds = batch;
    expect(ids(await getMangaByIds(['a', 'b']))).toEqual(['a', 'b']);
    expect(batch).toHaveBeenCalledWith(['a', 'b']);
  });

  it('lets one provider fail without losing the others', async () => {
    (provider('mangadex') as Provider).getMangaByIds = jest.fn(async () => {
      throw new Error('down');
    });
    getMangaMock('vortex').mockImplementation(async (id: string) => m(id));
    expect(ids(await getMangaByIds(['a', 'vortex:b']))).toEqual(['vortex:b']);
  });

  it('asks the providers at the same time, not one after the other', async () => {
    const events: string[] = [];
    const slow = (name: string) =>
      jest.fn(async (id: string) => {
        events.push(`start ${name}`);
        await new Promise((r) => setTimeout(r, 20));
        events.push(`end ${name}`);
        return m(id);
      });
    getMangaMock('mangaread').mockImplementation(slow('mangaread'));
    getMangaMock('vortex').mockImplementation(slow('vortex'));
    const found = await getMangaByIds(['mangaread:a', 'vortex:b']);
    expect(ids(found).sort()).toEqual(['mangaread:a', 'vortex:b']);
    // Both lookups began before either one finished.
    expect(events.slice(0, 2).sort()).toEqual(['start mangaread', 'start vortex']);
  });

  it('reports every title as dealt with, also the ones that failed', async () => {
    getMangaMock('mangaread').mockImplementation(async (id: string) => {
      if (id === 'gone') throw new Error('404');
      return m(id);
    });
    const counts: number[] = [];
    await getMangaByIds(['mangaread:here', 'mangaread:gone'], (n) => counts.push(n));
    expect(counts.reduce((a, b) => a + b, 0)).toBe(2);
  });

  it('gives up on a source that never answers, and keeps what the others found', async () => {
    jest.useFakeTimers();
    try {
      getMangaMock('mangaread').mockImplementation(() => new Promise(() => {})); // never answers
      getMangaMock('vortex').mockImplementation(async (id: string) => m(id));
      const pending = getMangaByIds(['mangaread:a', 'vortex:b']);
      await jest.advanceTimersByTimeAsync(25_000);
      expect(ids(await pending)).toEqual(['vortex:b']);
    } finally {
      jest.useRealTimers();
    }
  });
});

// --- searching every source at once ------------------------------------------------------

describe('searchAll', () => {
  it('merges every source, interleaving so no site floods the top', async () => {
    search('mangadex').mockResolvedValue(pageOf([m('a1'), m('a2'), m('a3')], 3, 0, 30));
    search('mangaread').mockResolvedValue(pageOf([m('b1'), m('b2')], 2, 0, 12));
    const res = await searchAll(searchOpts({ title: 'x' }));
    expect(ids(res.items)).toEqual(['a1', 'mangaread:b1', 'a2', 'mangaread:b2', 'a3']);
  });

  it('reports results as each source answers, before the slowest one has finished', async () => {
    let finishSlow!: (p: ReturnType<typeof pageOf>) => void;
    search('mangadex').mockImplementation(() => new Promise((resolve) => (finishSlow = resolve)));
    search('mangaread').mockResolvedValue(pageOf([m('b1')], 1));
    const seen: string[][] = [];
    const running = searchAll(searchOpts({ title: 'x' }), undefined, (items) => seen.push(ids(items)));
    await new Promise<void>((r) => setImmediate(() => r())); // the quick source has answered, mangadex has not
    expect(seen).toEqual([['mangaread:b1']]);
    finishSlow(pageOf([m('a1')], 1));
    const res = await running;
    expect(seen.at(-1)).toEqual(['a1', 'mangaread:b1']);
    expect(ids(res.items)).toEqual(['a1', 'mangaread:b1']); // the final result is the same as without a callback
  });

  it('does not report sources that fail or find nothing, and survives a callback that throws', async () => {
    search('mangadex').mockResolvedValue(pageOf([m('a1')], 1));
    search('mangaread').mockRejectedValue(new Error('blocked'));
    const calls = jest.fn(() => {
      throw new Error('screen is gone');
    });
    const res = await searchAll(searchOpts({ title: 'x' }), undefined, calls);
    expect(calls).toHaveBeenCalledTimes(1); // only mangadex had something to show
    expect(ids(res.items)).toEqual(['a1']);
  });

  it('skips a source that fails and still returns the others', async () => {
    search('mangadex').mockResolvedValue(pageOf([m('a1')], 1));
    search('vortex').mockRejectedValue(new Error('blocked'));
    const res = await searchAll(searchOpts({ title: 'x' }));
    expect(ids(res.items)).toEqual(['a1']);
    expect(res.state.done).toContain('vortex');
  });

  it('throws when every source fails on the first page', async () => {
    for (const p of listProviders()) search(p.id).mockRejectedValue(new Error('no network'));
    await expect(searchAll(searchOpts({ title: 'x' }))).rejects.toThrow('no network');
  });

  it('does not throw when sources are merely empty', async () => {
    const res = await searchAll(searchOpts({ title: 'x' }));
    expect(res.items).toEqual([]);
    expect(res.hasMore).toBe(false);
  });

  it('only queries sources that offer the chosen language', async () => {
    (provider('mangadex') as Provider).languages = [{ code: 'en', label: 'English' }, { code: 'fr', label: 'Français' }];
    search('mangadex').mockResolvedValue(pageOf([m('fr-title')], 1));
    await searchAll(searchOpts({ title: 'x', language: 'fr' }));
    expect(search('mangadex')).toHaveBeenCalled();
    expect(search('mangaread')).not.toHaveBeenCalled(); // English only
    expect(search('vortex')).not.toHaveBeenCalled();
  });

  it('forces the title order and gives each source its own paging offset', async () => {
    search('mangadex').mockResolvedValue(pageOf([m('a1')], 100, 0, 30)); // more to come
    search('mangaread').mockResolvedValue(pageOf([m('b1')], 20, 0, 12)); // more to come
    const first = await searchAll(searchOpts({ title: 'x' }));
    expect(first.state.offsets).toMatchObject({ mangadex: 30, mangaread: 12 });
    expect(first.hasMore).toBe(true);

    search('mangadex').mockClear();
    search('mangaread').mockClear();
    await searchAll(searchOpts({ title: 'x' }), first.state);
    expect(search('mangadex')).toHaveBeenCalledWith(expect.objectContaining({ offset: 30 }));
    expect(search('mangaread')).toHaveBeenCalledWith(expect.objectContaining({ offset: 12 }));
  });

  it('stops asking a source once it has no more results, until none are left', async () => {
    search('mangadex').mockResolvedValue(pageOf([m('a1')], 1, 0, 30)); // everything fit on page one
    search('mangaread').mockResolvedValue(pageOf([m('b1')], 40, 0, 12)); // more to come
    const first = await searchAll(searchOpts({ title: 'x' }));
    expect(first.state.done).toContain('mangadex');
    expect(first.hasMore).toBe(true);

    search('mangadex').mockClear();
    search('mangaread').mockResolvedValue(pageOf([m('b2')], 40, 12, 12)).mockResolvedValueOnce(pageOf([m('b2')], 13, 12, 12));
    const second = await searchAll(searchOpts({ title: 'x' }), first.state);
    expect(search('mangadex')).not.toHaveBeenCalled();
    expect(ids(second.items)).toEqual(['mangaread:b2']);
    expect(second.hasMore).toBe(false);
  });

  it('treats an empty page as the end for that source', async () => {
    search('mangadex').mockResolvedValue(pageOf([], 999, 0, 30));
    expect((await searchAll(searchOpts({ title: 'x' }))).state.done).toContain('mangadex');
  });

  it('does not throw on a later page when a source fails (only the first page throws)', async () => {
    search('mangadex').mockResolvedValue(pageOf([m('a1')], 100, 0, 30));
    const first = await searchAll(searchOpts({ title: 'x' }));
    search('mangadex').mockRejectedValue(new Error('rate limited'));
    const second = await searchAll(searchOpts({ title: 'x' }), first.state);
    expect(second.items).toEqual([]);
    expect(second.state.done).toContain('mangadex');
  });
});

// --- type look-up -----------------------------------------------------------------------

describe('type filter on sources that do not show a title\'s type', () => {
  it('looks the type up from the title page and keeps only matching titles', async () => {
    search('mangaread').mockResolvedValue(pageOf([m('t1', { type: 'other' }), m('t2', { type: 'other' }), m('t3', { type: 'manhwa' })]));
    getMangaMock('mangaread').mockImplementation(async (id: string) => m(id, { type: id === 't1' ? 'manhwa' : 'manga' }));
    const page = await searchManga({ ...searchOpts({ type: 'manhwa' }), provider: 'mangaread' });
    expect(ids(page.items)).toEqual(['mangaread:t1', 'mangaread:t3']);
    expect(page.items.every((x) => x.type === 'manhwa')).toBe(true);
  });

  it('looks each title up only once, even across searches', async () => {
    search('mangaread').mockResolvedValue(pageOf([m('u1', { type: 'other' })]));
    getMangaMock('mangaread').mockImplementation(async (id: string) => m(id, { type: 'manga' }));
    await searchManga({ ...searchOpts({ type: 'manga' }), provider: 'mangaread' });
    await searchManga({ ...searchOpts({ type: 'manga' }), provider: 'mangaread' });
    await searchManga({ ...searchOpts({ type: 'manhwa' }), provider: 'mangaread' });
    expect(getMangaMock('mangaread')).toHaveBeenCalledTimes(1);
  });

  it('drops titles whose type could not be found out', async () => {
    search('mangaread').mockResolvedValue(pageOf([m('v1', { type: 'other' }), m('v2', { type: 'other' })]));
    getMangaMock('mangaread').mockImplementation(async (id: string) => {
      if (id === 'v1') throw new Error('timeout');
      return m(id, { type: 'manhua' });
    });
    const page = await searchManga({ ...searchOpts({ type: 'manhua' }), provider: 'mangaread' });
    expect(ids(page.items)).toEqual(['mangaread:v2']);
  });

  it('does no look-ups without a type filter', async () => {
    search('mangaread').mockResolvedValue(pageOf([m('w1', { type: 'other' })]));
    await searchManga({ ...searchOpts(), provider: 'mangaread' });
    await searchManga({ ...searchOpts({ type: 'all' }), provider: 'mangaread' });
    expect(getMangaMock('mangaread')).not.toHaveBeenCalled();
  });

  it('does no look-ups for titles that already have a type', async () => {
    search('mangadex').mockResolvedValue(pageOf([m('x1', { type: 'manhwa' }), m('x2', { type: 'manga' })]));
    const page = await searchManga({ ...searchOpts({ type: 'manhwa' }), provider: 'mangadex' });
    expect(ids(page.items)).toEqual(['x1']);
    expect(getMangaMock('mangadex')).not.toHaveBeenCalled();
  });

  it('applies to the merged all-sources search too', async () => {
    search('mangadex').mockResolvedValue(pageOf([m('y1', { type: 'manga' }), m('y2', { type: 'manhwa' })]));
    search('mangaread').mockResolvedValue(pageOf([m('y3', { type: 'other' })]));
    getMangaMock('mangaread').mockResolvedValue(m('y3', { type: 'manhwa' }));
    const res = await searchAll(searchOpts({ title: 'x', type: 'manhwa' }));
    expect(ids(res.items).sort()).toEqual(['mangaread:y3', 'y2']);
  });
});

// --- manga and light novels are separate libraries with separate sources -----------------

describe('content kinds (manga vs light novels)', () => {
  it('lists only the sources of the chosen kind', () => {
    const manga = visibleProviders(true, 'manga').map((p) => p.id);
    const novel = visibleProviders(true, 'novel').map((p) => p.id);
    expect(novel).toEqual(['rinkonovels', 'novelbin', 'readnovelfull', 'freewebnovel']);
    expect(manga).toContain('mangadex');
    for (const id of novel) expect(manga).not.toContain(id);
    expect(visibleProviders(false).map((p) => p.id)).not.toContain('novelbin'); // manga is the default kind
  });

  it('falls back to the default source of the same kind', () => {
    expect(usableProviderId('novelbin', false, 'novel')).toBe('novelbin');
    expect(usableProviderId('mangadex', false, 'novel')).toBe(DEFAULT_NOVEL_PROVIDER_ID); // a manga source is not a novel source
    expect(usableProviderId('novelbin', false, 'manga')).toBe(DEFAULT_PROVIDER_ID);
    expect(usableProviderId(undefined, false, 'novel')).toBe(DEFAULT_NOVEL_PROVIDER_ID);
  });

  it('tells which library a title belongs to from its id', () => {
    expect(kindOfId('some-bare-mangadex-id')).toBe('manga');
    expect(kindOfId('mangaread:one-piece')).toBe('manga');
    expect(kindOfId('novelbin:some-novel')).toBe('novel');
    expect(kindOfId('rinkonovels:can-i-cry-now')).toBe('novel');
    expect(kindOfId('gone-source:x')).toBe('manga'); // unknown sources count as manga
  });

  it('a search across all sources only asks the sources of the chosen kind', async () => {
    search('novelbin').mockResolvedValue(pageOf([m('n1', { type: 'novel' })], 1));
    const novels = await searchAll({ ...searchOpts({ title: 'x' }), kind: 'novel' });
    expect(ids(novels.items)).toEqual(['novelbin:n1']);
    expect(search('mangadex')).not.toHaveBeenCalled();
    expect(search('mangaread')).not.toHaveBeenCalled();

    search('novelbin').mockClear();
    await searchAll(searchOpts({ title: 'x' })); // manga is the default
    expect(search('novelbin')).not.toHaveBeenCalled();
    expect(search('mangadex')).toHaveBeenCalled();
  });

  it('reads chapter text from the source the title belongs to', async () => {
    const fn = jest.fn(async () => ['One.', 'Two.']);
    (provider('novelbin') as Provider).getChapterText = fn;
    expect(await getChapterText('novelbin:n1', 'ch-5')).toEqual(['One.', 'Two.']);
    expect(fn).toHaveBeenCalledWith('ch-5');
  });

  it('refuses to read text from a source that has none', async () => {
    await expect(getChapterText('mangaread:x', 'c1')).rejects.toThrow(/no text chapters/);
  });
});

// --- switching a title to another source -------------------------------------------------

describe('findOnOtherSources', () => {
  const opts = { language: 'en', ratings: ['safe', 'suggestive', 'erotica', 'pornographic'] as const, showMature: true, kind: 'manga' as const };
  const call = (title: string, id = 'hentai20:wireless', altTitle?: string) =>
    findOnOtherSources({ id, title, altTitle }, { ...opts, ratings: [...opts.ratings] });

  it('returns only the sources that have the same title, never the source it is on', async () => {
    search('manhwa18').mockImplementation(async (o) => pageOf([m('wireless-onahole', { title: 'Wireless Onahole (Uncensored)' })], 1, o.offset ?? 0));
    search('hentai20').mockImplementation(async (o) => pageOf([m('wireless', { title: 'Wireless Onahole' })], 1, o.offset ?? 0));
    search('mangaread').mockImplementation(async (o) => pageOf([m('other', { title: 'Something Completely Different' })], 1, o.offset ?? 0));
    const found = await call('Wireless Onahole');
    expect(found.map((x) => x.providerId)).toEqual(['manhwa18']);
    expect(found[0].manga.id).toBe('manhwa18:wireless-onahole');
    expect(found[0].providerName).toBe('manhwa18');
    expect(search('hentai20')).not.toHaveBeenCalled();
  });

  it('picks the surest match of a source', async () => {
    search('manhwa18').mockImplementation(async (o) =>
      pageOf([m('b', { title: 'Wireless Onahole Special Edition Two' }), m('a', { title: 'Wireless Onahole' })], 2, o.offset ?? 0),
    );
    const found = await call('Wireless Onahole (Uncensored)');
    expect(found[0].manga.id).toBe('manhwa18:a');
  });

  it('also matches on the other name of a title', async () => {
    search('manhwa18').mockImplementation(async (o) => pageOf([m('x', { title: 'Totally Different Name' })], 1, o.offset ?? 0));
    expect(await call('Wireless Onahole')).toEqual([]);
    search('manhwa18').mockImplementation(async (o) => pageOf([m('x', { title: 'Other Name Here', altTitle: 'Wireless Onahole' })], 1, o.offset ?? 0));
    expect((await call('Wireless Onahole')).map((x) => x.providerId)).toEqual(['manhwa18']);
  });

  it('leaves out a source that fails, and keeps what the others found', async () => {
    search('manhwa18').mockRejectedValue(new Error('down'));
    search('mangaread').mockImplementation(async (o) => pageOf([m('w', { title: 'Wireless Onahole' })], 1, o.offset ?? 0));
    const found = await call('Wireless Onahole');
    expect(found.map((x) => x.providerId)).toEqual(['mangaread']);
  });

  it('does not ask 18+ sources while mature titles are off', async () => {
    search('manhwa18').mockImplementation(async (o) => pageOf([m('w', { title: 'Wireless Onahole' })], 1, o.offset ?? 0));
    const found = await findOnOtherSources({ id: 'mangaread:w', title: 'Wireless Onahole' }, { ...opts, ratings: ['safe'], showMature: false });
    expect(found.find((x) => x.providerId === 'manhwa18')).toBeUndefined();
    expect(search('manhwa18')).not.toHaveBeenCalled();
  });

  it('only asks sources of the same kind (manga with manga, novels with novels)', async () => {
    await call('Wireless Onahole');
    expect(search('novelbin')).not.toHaveBeenCalled();
    expect(search('mangaread')).toHaveBeenCalled();
  });
});

// --- the update check lets the user go first ----------------------------------------------

describe('the update check and the user loading something', () => {
  beforeEach(() => _resetForeground());
  afterEach(() => jest.useRealTimers());

  it('looks titles up only a few at a time, in order', async () => {
    let open = 0;
    let peak = 0;
    getMangaMock('mangaread').mockImplementation(async (id: string) => {
      open++;
      peak = Math.max(peak, open);
      await new Promise((r) => setTimeout(r, 5));
      open--;
      return m(id);
    });
    const found = await getMangaByIds(['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((x) => `mangaread:${x}`));
    expect(ids(found)).toEqual(['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((x) => `mangaread:${x}`));
    expect(peak).toBeLessThanOrEqual(3);
  });

  it('holds back while the user is opening something, then carries on', async () => {
    jest.useFakeTimers();
    let release!: () => void;
    (provider('mangaread').getChapterPages as jest.Mock).mockImplementationOnce(
      () => new Promise<string[]>((resolve) => (release = () => resolve(['p1']))),
    );
    getMangaMock('vortex').mockImplementation(async (id: string) => m(id));

    const opening = getChapterPages('mangaread:a', 'ch1', false); // the user opens a chapter
    const check = getMangaByIds(['vortex:x']); // the update check wants to ask too
    await jest.advanceTimersByTimeAsync(3000);
    expect(getMangaMock('vortex')).not.toHaveBeenCalled(); // the user's chapter goes first

    release();
    await opening;
    await jest.advanceTimersByTimeAsync(2500);
    expect(ids(await check)).toEqual(['vortex:x']);
  });

  it('the title screen and search count as the user too', async () => {
    jest.useFakeTimers();
    let finish!: () => void;
    search('mangaread').mockImplementation(() => new Promise((resolve) => (finish = () => resolve(pageOf([], 0, 0)))));
    getMangaMock('vortex').mockImplementation(async (id: string) => m(id));
    const typing = searchManga({ ...searchOpts({ title: 'x' }), provider: 'mangaread' });
    const check = getMangaByIds(['vortex:x']);
    await jest.advanceTimersByTimeAsync(2000);
    expect(getMangaMock('vortex')).not.toHaveBeenCalled();
    finish();
    await typing;
    await jest.advanceTimersByTimeAsync(2500);
    await check;
    expect(getMangaMock('vortex')).toHaveBeenCalledTimes(1);
  });
});

// --- the next chapter is kept ready -----------------------------------------------------------------------------

describe('kept chapters (so Next opens at once)', () => {
  const pagesMock = () => provider('mangaread').getChapterPages as jest.Mock;
  beforeEach(() => {
    _clearChapterCaches();
    _resetForeground();
    pagesMock().mockReset().mockImplementation(async (chapterId: string) => [`${chapterId}-1.jpg`, `${chapterId}-2.jpg`]);
    (provider('novelbin').getChapterText as jest.Mock | undefined) ??= jest.fn();
  });
  afterEach(() => jest.useRealTimers());

  it('asks the source once when the same chapter is asked for again (fetched ahead, then opened)', async () => {
    const first = await getChapterPages('mangaread:a', 'c2', false);
    const again = await getChapterPages('mangaread:a', 'c2', false);
    expect(again).toBe(first);
    expect(pagesMock()).toHaveBeenCalledTimes(1);
  });

  it('two asks at the same moment share one request', async () => {
    await Promise.all([getChapterPages('mangaread:a', 'c2', false), getChapterPages('mangaread:a', 'c2', false)]);
    expect(pagesMock()).toHaveBeenCalledTimes(1);
  });

  it('keeps chapters, titles and data-saver choices apart', async () => {
    await getChapterPages('mangaread:a', 'c2', false);
    await getChapterPages('mangaread:a', 'c3', false);
    await getChapterPages('mangaread:b', 'c2', false);
    await getChapterPages('mangaread:a', 'c2', true);
    expect(pagesMock()).toHaveBeenCalledTimes(4);
  });

  it('asks again after five minutes (picture addresses can expire)', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-12-08T10:00:00.000Z'));
    await getChapterPages('mangaread:a', 'c2', false);
    jest.setSystemTime(new Date('2026-12-08T10:04:00.000Z'));
    await getChapterPages('mangaread:a', 'c2', false);
    expect(pagesMock()).toHaveBeenCalledTimes(1);
    jest.setSystemTime(new Date('2026-12-08T10:06:00.000Z'));
    await getChapterPages('mangaread:a', 'c2', false);
    expect(pagesMock()).toHaveBeenCalledTimes(2);
  });

  it('force asks the source again (a picture failed to load)', async () => {
    await getChapterPages('mangaread:a', 'c2', false);
    await getChapterPages('mangaread:a', 'c2', false, true);
    expect(pagesMock()).toHaveBeenCalledTimes(2);
  });

  it('never keeps a failed request: the next ask tries again', async () => {
    pagesMock().mockRejectedValueOnce(new Error('offline'));
    await expect(getChapterPages('mangaread:a', 'c2', false)).rejects.toThrow('offline');
    await expect(getChapterPages('mangaread:a', 'c2', false)).resolves.toEqual(['c2-1.jpg', 'c2-2.jpg']);
    expect(pagesMock()).toHaveBeenCalledTimes(2);
  });

  it('keeps at most 30 chapters, dropping the oldest', async () => {
    for (let i = 0; i < 31; i++) await getChapterPages('mangaread:a', `c${i}`, false);
    expect(pagesMock()).toHaveBeenCalledTimes(31);
    await getChapterPages('mangaread:a', 'c30', false); // newest: kept
    expect(pagesMock()).toHaveBeenCalledTimes(31);
    await getChapterPages('mangaread:a', 'c0', false); // oldest: gone
    expect(pagesMock()).toHaveBeenCalledTimes(32);
  });

  it('keeps the text of a novel chapter the same way', async () => {
    const text = provider('novelbin').getChapterText as jest.Mock;
    text.mockReset().mockResolvedValue(['one', 'two']);
    await getChapterText('novelbin:n', 'c2');
    await getChapterText('novelbin:n', 'c2');
    expect(text).toHaveBeenCalledTimes(1);
  });
});

describe('a chapter request that never ends', () => {
  const pagesMock = () => provider('mangaread').getChapterPages as jest.Mock;
  beforeEach(() => {
    _clearChapterCaches();
    _resetForeground();
  });
  afterEach(() => jest.useRealTimers());

  it('is not handed out again: after 45 seconds the next ask starts a new request', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-12-08T10:00:00.000Z'));
    pagesMock().mockReset().mockImplementationOnce(() => new Promise<string[]>(() => {})); // never answers
    void getChapterPages('mangaread:a', 'c2', false);
    pagesMock().mockImplementation(async () => ['p1']);

    jest.setSystemTime(new Date('2026-12-08T10:00:30.000Z'));
    void getChapterPages('mangaread:a', 'c2', false); // still within 45 s: shares the waiting request
    expect(pagesMock()).toHaveBeenCalledTimes(1);

    jest.setSystemTime(new Date('2026-12-08T10:00:46.000Z'));
    await expect(getChapterPages('mangaread:a', 'c2', false)).resolves.toEqual(['p1']);
    expect(pagesMock()).toHaveBeenCalledTimes(2);
  });

  it('force always starts a new request, even when one is waiting', async () => {
    pagesMock().mockReset().mockImplementationOnce(() => new Promise<string[]>(() => {}));
    void getChapterPages('mangaread:a', 'c3', false);
    pagesMock().mockImplementation(async () => ['p9']);
    await expect(getChapterPages('mangaread:a', 'c3', false, true)).resolves.toEqual(['p9']);
  });
});

describe('releaseMemory', () => {
  it('empties every cache, so everything is fetched again when needed', async () => {
    primeChapterCache('mangaread:r1', 'en', []);
    await getMangaCached('mangaread:r1');
    expect(_cacheSizes().chapters + _cacheSizes().manga).toBeGreaterThan(0);
    releaseMemory();
    expect(_cacheSizes()).toEqual({ manga: 0, chapters: 0 });
  });
});

describe('the title and chapter caches have a limit', () => {
  it('keep at most 40 titles, so a big update check cannot fill the phone with chapter lists', async () => {
    for (let i = 0; i < 70; i++) primeChapterCache(`mangaread:t${i}`, 'en', []);
    expect(_cacheSizes().chapters).toBeLessThanOrEqual(40);
    for (let i = 0; i < 70; i++) await getMangaCached(`mangaread:g${i}`);
    expect(_cacheSizes().manga).toBeLessThanOrEqual(40);
  });

  it('drop the oldest first and keep the newest', async () => {
    for (let i = 0; i < 45; i++) primeChapterCache(`mangaread:o${i}`, 'en', [{ key: String(i) } as never]);
    // the newest is still there: asking for it does not call the source
    const getChapters = provider('mangaread').getChapters as jest.Mock;
    getChapters.mockClear();
    const newest = await getChaptersCached({ id: 'mangaread:o44' } as Manga, 'en');
    expect(newest).toEqual([{ key: '44' }]);
    expect(getChapters).not.toHaveBeenCalled();
    // the oldest was dropped: it is fetched again
    await getChaptersCached({ id: 'mangaread:o0' } as Manga, 'en');
    expect(getChapters).toHaveBeenCalledTimes(1);
  });
});

describe('findMangaByNames (the manga an anime is based on)', () => {
  const opts = { language: 'en', ratings: ['safe', 'suggestive'] as ('safe' | 'suggestive')[], showMature: false };

  it('asks the chosen source first and stops there when it has the series', async () => {
    search('asura').mockImplementation(async (o) => pageOf([m('solo', { title: 'Solo Leveling' })], 1, o.offset ?? 0));
    search('mangadex').mockImplementation(async (o) => pageOf([m('sl', { title: 'Solo Leveling' })], 1, o.offset ?? 0));
    const found = await findMangaByNames(['Solo Leveling', 'Na Honjaman Level Up'], { ...opts, prefer: 'asura' });
    expect(found?.manga.id).toBe('asura:solo');
    expect(search('mangadex')).not.toHaveBeenCalled();
  });

  it('tries the other name, then the other sources, first in the source list winning', async () => {
    search('asura').mockImplementation(async (o) => pageOf([m('x', { title: 'Something Else' })], 1, o.offset ?? 0));
    search('mgeko').mockImplementation(async (o) => pageOf([m('k', { title: 'Kimetsu no Yaiba' })], 1, o.offset ?? 0));
    search('vortex').mockImplementation(async (o) => pageOf([m('v', { title: 'Kimetsu no Yaiba' })], 1, o.offset ?? 0));
    const found = await findMangaByNames(['Demon Slayer', 'Kimetsu no Yaiba'], { ...opts, prefer: 'asura' });
    expect(search('asura')).toHaveBeenCalledTimes(2); // both names
    expect(found?.manga.id).toBe('vortex:v'); // vortex comes before mgeko in the source list
  });

  it('never looks at 18+, novel or anime sources while mature titles are off, and finds nothing when no source has it', async () => {
    const found = await findMangaByNames(['Nowhere'], opts);
    expect(found).toBeNull();
    expect(search('manhwa18')).not.toHaveBeenCalled();
    expect(search('rinkonovels')).not.toHaveBeenCalled();
    expect(search('anilist')).not.toHaveBeenCalled();
  });
});
