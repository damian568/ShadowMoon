import { parse } from 'node-html-parser';

import { clearPageCache, getHtml, getHtmlText, imgUrl, parseReleaseDate, text } from '../providers/html';
import { FOREGROUND_MAX_MS, asForeground } from '../utils/foreground';
import { REQUEST_TIMEOUT_MS } from '../utils/net';
import { instantTimers, mockFetch } from './helpers';

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

describe('parseReleaseDate', () => {
  beforeEach(() => jest.useFakeTimers().setSystemTime(new Date('2026-11-04T12:00:00.000Z')));

  it.each([
    ['30 secs ago', '2026-11-04T11:59:30.000Z'],
    ['5 mins ago', '2026-11-04T11:55:00.000Z'],
    ['2 hours ago', '2026-11-04T10:00:00.000Z'],
    ['2 days ago', '2026-11-02T12:00:00.000Z'],
    ['1 week ago', '2026-10-28T12:00:00.000Z'],
    ['about 2 months', '2026-09-05T12:00:00.000Z'],
    ['1 year ago', '2025-11-04T12:00:00.000Z'],
  ])('reads relative dates: %s', (raw, iso) => {
    expect(parseReleaseDate(raw)).toBe(iso);
  });

  it('reads "yesterday"', () => {
    expect(parseReleaseDate('Yesterday')).toBe('2026-11-03T12:00:00.000Z');
  });

  it('reads absolute dates', () => {
    expect(new Date(parseReleaseDate('March 3, 2024')).getFullYear()).toBe(2024);
  });

  it('falls back to now for anything it cannot read', () => {
    expect(parseReleaseDate('')).toBe('2026-11-04T12:00:00.000Z');
    expect(parseReleaseDate('soon™')).toBe('2026-11-04T12:00:00.000Z');
  });
});

describe('text and imgUrl', () => {
  const el = (html: string) => parse(html).firstChild as ReturnType<typeof parse>;

  it('text collapses whitespace and handles missing elements', () => {
    expect(text(el('<p>  Hello \n\t world  </p>'))).toBe('Hello world');
    expect(text(null)).toBe('');
    expect(text(undefined)).toBe('');
  });

  it('imgUrl prefers lazy-load attributes and trims stray whitespace', () => {
    expect(imgUrl(el('<img src="a.jpg" data-src="  https://x.test/b.jpg\n">'))).toBe('https://x.test/b.jpg');
    expect(imgUrl(el('<img src="\n\t\thttps://x.test/c.jpg">'))).toBe('https://x.test/c.jpg');
  });

  it('imgUrl makes protocol-relative URLs absolute', () => {
    expect(imgUrl(el('<img src="//cdn.test/d.png">'))).toBe('https://cdn.test/d.png');
  });

  it('imgUrl falls back to the first srcset entry', () => {
    expect(imgUrl(el('<img srcset="https://x.test/e.png 1x, https://x.test/f.png 2x">'))).toBe('https://x.test/e.png');
  });

  it('imgUrl ignores inline data: placeholders and missing images', () => {
    expect(imgUrl(el('<img src="data:image/gif;base64,AAAA">'))).toBe('');
    expect(imgUrl(null)).toBe('');
  });
});

describe('getHtmlText', () => {
  beforeEach(() => {
    instantTimers();
  });

  it('returns the page body', async () => {
    const fetchMock = mockFetch([['site.test', '<p>hi</p>']]);
    await expect(getHtmlText('https://site.test/a', 'Site')).resolves.toBe('<p>hi</p>');
    expect(fetchMock).toHaveBeenCalledWith('https://site.test/a', expect.objectContaining({ headers: expect.any(Object) }));
  });

  it('sends a browser-like User-Agent', async () => {
    const fetchMock = mockFetch([['site.test', 'ok']]);
    await getHtmlText('https://site.test/', 'Site');
    const headers = (fetchMock.mock.calls[0] as unknown as [string, { headers: Record<string, string> }])[1].headers;
    expect(headers['User-Agent']).toMatch(/Mozilla/);
  });

  it('retries a rate-limited request and then succeeds', async () => {
    let calls = 0;
    const fetchMock = mockFetch([['site.test', () => (++calls < 3 ? { status: 429 } : '<p>finally</p>')]]);
    await expect(getHtmlText('https://site.test/', 'Site')).resolves.toBe('<p>finally</p>');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('gives up after repeated server errors', async () => {
    const fetchMock = mockFetch([['site.test', { status: 500 }]]);
    await expect(getHtmlText('https://site.test/', 'Site')).rejects.toThrow('Site request failed (500)');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('explains a 404', async () => {
    mockFetch([['site.test', { status: 404 }]]);
    await expect(getHtmlText('https://site.test/x', 'Site')).rejects.toThrow('Not found on Site.');
  });

  it.each([403, 503])('reports bot protection on a %i', async (status) => {
    mockFetch([['site.test', { status }]]);
    await expect(getHtmlText('https://site.test/', 'Site')).rejects.toThrow(/Site blocked the request \(bot protection\)/);
  });

  it('recognises a Cloudflare "Just a moment" page served with status 200', async () => {
    mockFetch([['site.test', '<html><head><title>Just a moment...</title></head></html>']]);
    await expect(getHtmlText('https://site.test/', 'Site')).rejects.toThrow(/Site is showing a bot check/);
  });

  it('turns a network failure into a friendly message', async () => {
    globalThis.fetch = jest.fn().mockRejectedValue(new TypeError('Network request failed')) as unknown as typeof fetch;
    await expect(getHtmlText('https://site.test/', 'Site')).rejects.toThrow('Network error — check your internet connection.');
  });

  it('spaces requests to the same website 500 ms apart, but never makes another website wait', async () => {
    jest.restoreAllMocks();
    const delays: number[] = [];
    jest.spyOn(globalThis, 'setTimeout').mockImplementation(((fn: () => void, ms?: number) => {
      if (ms !== REQUEST_TIMEOUT_MS && ms !== FOREGROUND_MAX_MS) delays.push(ms ?? 0); // deadlines are not waits
      fn();
      return 0;
    }) as unknown as typeof setTimeout);
    jest.spyOn(Date, 'now').mockReturnValue(5_000_000);
    mockFetch([['.test', '<p>ok</p>']]);

    await Promise.all([
      getHtmlText('https://busy.test/1', 'Busy'),
      getHtmlText('https://busy.test/2', 'Busy'),
      getHtmlText('https://busy.test/3', 'Busy'),
    ]);
    expect(delays).toEqual([500, 1000]); // the first goes at once, the next two wait their turn

    delays.length = 0;
    await Promise.all([getHtmlText('https://other.test/1', 'Other'), getHtmlText('https://another.test/1', 'Another')]);
    expect(delays).toEqual([]); // different websites do not queue behind busy.test
    jest.restoreAllMocks();
  });

  it('a request the user is waiting for does not stand behind the background ones', async () => {
    jest.restoreAllMocks();
    const delays: number[] = [];
    jest.spyOn(globalThis, 'setTimeout').mockImplementation(((fn: () => void, ms?: number) => {
      if (ms !== REQUEST_TIMEOUT_MS && ms !== FOREGROUND_MAX_MS) delays.push(ms ?? 0); // deadlines are not waits
      fn();
      return 0;
    }) as unknown as typeof setTimeout);
    jest.spyOn(Date, 'now').mockReturnValue(7_000_000);
    mockFetch([['.test', '<p>ok</p>']]);

    // The update check has filled the line: the next free place is 1.5 s away.
    await Promise.all([1, 2, 3].map((n) => getHtmlText(`https://line.test/${n}`, 'Line')));
    expect(delays).toEqual([500, 1000]);

    delays.length = 0;
    await asForeground(() => getHtmlText('https://line.test/user', 'Line'));
    expect(delays).toEqual([500]); // only the gap after the last request, not the whole line
    jest.restoreAllMocks();
  });

  it('getHtml parses the page', async () => {
    mockFetch([['site.test', '<h1 id="t">Title</h1>']]);
    const doc = await getHtml('https://site.test/', 'Site');
    expect(text(doc.querySelector('#t'))).toBe('Title');
  });
});

describe('saved pages (a page asked for again soon is not downloaded again)', () => {
  beforeEach(() => {
    instantTimers();
    jest.spyOn(Date, 'now').mockReturnValue(10_000_000);
  });

  it('asking for the same page twice makes one request (title details, then chapter list)', async () => {
    const f = mockFetch([['site.test', '<p>title</p>']]);
    const first = await getHtmlText('https://site.test/manga/a', 'Site');
    const second = await getHtmlText('https://site.test/manga/a', 'Site');
    expect(second).toBe(first);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('two asks at the same moment share one request', async () => {
    const f = mockFetch([['site.test', '<p>title</p>']]);
    await Promise.all([getHtmlText('https://site.test/manga/a', 'Site'), getHtmlText('https://site.test/manga/a', 'Site')]);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('other pages are separate', async () => {
    const f = mockFetch([['site.test', '<p>x</p>']]);
    await getHtmlText('https://site.test/manga/a', 'Site');
    await getHtmlText('https://site.test/manga/b', 'Site');
    expect(f).toHaveBeenCalledTimes(2);
  });

  it('a saved page is only kept for 30 seconds', async () => {
    const f = mockFetch([['site.test', '<p>x</p>']]);
    await getHtmlText('https://site.test/manga/a', 'Site');
    (Date.now as jest.Mock).mockReturnValue(10_000_000 + 29_000);
    await getHtmlText('https://site.test/manga/a', 'Site');
    expect(f).toHaveBeenCalledTimes(1);
    (Date.now as jest.Mock).mockReturnValue(10_000_000 + 31_000);
    await getHtmlText('https://site.test/manga/a', 'Site');
    expect(f).toHaveBeenCalledTimes(2);
  });

  it('a failed request is never kept: the next ask tries the website again', async () => {
    let answer: { status: number; body?: string } = { status: 404 };
    const f = mockFetch([['site.test', () => answer]]);
    await expect(getHtmlText('https://site.test/manga/a', 'Site')).rejects.toThrow('Not found');
    answer = { status: 200, body: '<p>back</p>' };
    await expect(getHtmlText('https://site.test/manga/a', 'Site')).resolves.toContain('back');
    expect(f).toHaveBeenCalledTimes(2);
  });

  it('a form submission (a search) is never saved', async () => {
    const f = mockFetch([['site.test', '<p>x</p>']]);
    await getHtmlText('https://site.test/search', 'Site', 0, { q: 'a' });
    await getHtmlText('https://site.test/search', 'Site', 0, { q: 'a' });
    expect(f).toHaveBeenCalledTimes(2);
  });

  it('clearPageCache makes the next ask go to the website (a manual refresh)', async () => {
    const f = mockFetch([['site.test', '<p>x</p>']]);
    await getHtmlText('https://site.test/manga/a', 'Site');
    clearPageCache();
    await getHtmlText('https://site.test/manga/a', 'Site');
    expect(f).toHaveBeenCalledTimes(2);
  });

  it('keeps at most 40 pages, dropping the oldest', async () => {
    const f = mockFetch([['site.test', '<p>x</p>']]);
    for (let i = 0; i < 41; i++) await getHtmlText(`https://site.test/p/${i}`, 'Site');
    expect(f).toHaveBeenCalledTimes(41);
    await getHtmlText('https://site.test/p/40', 'Site'); // newest: still saved
    expect(f).toHaveBeenCalledTimes(41);
    await getHtmlText('https://site.test/p/0', 'Site'); // oldest: gone
    expect(f).toHaveBeenCalledTimes(42);
  });
});
