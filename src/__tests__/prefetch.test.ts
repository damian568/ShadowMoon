import { Image } from 'expo-image';

import {
  LARGE_IMAGES,
  NORMAL_IMAGES,
  PREFETCH_AHEAD,
  PREFETCH_PARALLEL,
  SAVER_IMAGES,
  _resetPrefetch,
  nextChapterStep,
  prefetchPages,
  prefetchPlan,
} from '../utils/prefetch';

jest.mock('expo-image', () => ({ Image: { prefetch: jest.fn() } }));
const prefetch = Image.prefetch as unknown as jest.Mock;

const pages = Array.from({ length: 12 }, (_, i) => `https://cdn.test/${i}.jpg`);
const settle = () => new Promise<void>((r) => setImmediate(() => r()));
/** The addresses asked for so far, in order. */
const asked = () => prefetch.mock.calls.map((c) => (c[0] as string[])[0]);

beforeEach(() => {
  _resetPrefetch();
  prefetch.mockReset().mockResolvedValue(true);
});

describe('prefetchPages', () => {
  it('downloads the next pages to the disk cache, and only that many', async () => {
    prefetchPages(pages, 3);
    await settle();
    expect(asked()).toEqual(pages.slice(3, 3 + PREFETCH_AHEAD));
    expect(prefetch).toHaveBeenCalledWith([pages[3]], 'disk');
  });

  it('does not ask for the same page twice when the reader moves one page at a time', async () => {
    prefetchPages(pages, 1); // pages 1-4
    await settle();
    prefetchPages(pages, 2); // only page 5 is new
    await settle();
    expect(asked()).toEqual([pages[1], pages[2], pages[3], pages[4], pages[5]]);
    prefetchPages(pages, 2); // nothing new
    await settle();
    expect(prefetch).toHaveBeenCalledTimes(5);
  });

  it('stops at the end of the chapter and ignores a start past it', async () => {
    prefetchPages(pages, 10);
    await settle();
    expect(asked()).toEqual([pages[10], pages[11]]);
    prefetchPages(pages, 50);
    prefetchPages([], 0);
    await settle();
    expect(prefetch).toHaveBeenCalledTimes(2);
  });

  it('takes a custom count (the first pages of the next chapter)', async () => {
    prefetchPages(pages, 0, 3);
    await settle();
    expect(asked()).toEqual(pages.slice(0, 3));
  });

  it('forgets pages that failed to download, so a later call tries them again', async () => {
    prefetch.mockResolvedValueOnce(false);
    prefetchPages(pages, 0, 2);
    await settle();
    prefetchPages(pages, 0, 2);
    await settle();
    expect(prefetch).toHaveBeenCalledTimes(3); // 2 first time, then only the failed one
    expect(asked()[2]).toBe(pages[0]);
  });

  it('also forgets pages when the download throws, and never lets the error escape', async () => {
    prefetch.mockRejectedValueOnce(new Error('offline'));
    expect(() => prefetchPages(pages, 0, 2)).not.toThrow();
    await settle();
    prefetchPages(pages, 0, 2);
    await settle();
    expect(prefetch).toHaveBeenCalledTimes(3);
  });
});

describe('how many pages download at the same time', () => {
  /** A download that stays open until it is finished by hand. */
  function holdDownloads() {
    const finish: (() => void)[] = [];
    let open = 0;
    let peak = 0;
    prefetch.mockReset().mockImplementation(
      () =>
        new Promise<boolean>((resolve) => {
          open++;
          peak = Math.max(peak, open);
          finish.push(() => {
            open--;
            resolve(true);
          });
        }),
    );
    return { finish, peak: () => peak };
  }

  it('never more than the limit, and the next page starts as soon as one finishes', async () => {
    const held = holdDownloads();
    prefetchPages(pages, 0, 6, 2);
    await settle();
    expect(prefetch).toHaveBeenCalledTimes(2); // pages 0 and 1 only
    held.finish.shift()!();
    await settle();
    expect(prefetch).toHaveBeenCalledTimes(3); // page 2 started when page 0 ended
    while (held.finish.length) {
      held.finish.shift()!();
      await settle();
    }
    expect(asked()).toEqual(pages.slice(0, 6));
    expect(held.peak()).toBe(2);
  });

  it('downloads the nearest page first', async () => {
    holdDownloads();
    prefetchPages(pages, 4, 3, 1);
    await settle();
    expect(asked()).toEqual([pages[4]]);
  });

  it('drops waiting pages the reader has jumped past, instead of downloading them', async () => {
    const held = holdDownloads();
    prefetchPages(pages, 0, 5, 1); // page 0 downloading, 1-4 waiting
    await settle();
    prefetchPages(pages, 8, 3, 1); // the reader jumped to the end: 8-10 wanted, 1-4 no longer
    await settle();
    while (held.finish.length) {
      held.finish.shift()!();
      await settle();
    }
    expect(asked()).toEqual([pages[0], pages[8], pages[9], pages[10]]);
  });

  it('a dropped page is asked for again if the reader comes back to it', async () => {
    const held = holdDownloads();
    prefetchPages(pages, 0, 3, 1);
    await settle();
    prefetchPages(pages, 8, 1, 1); // pages 1-2 dropped
    prefetchPages(pages, 1, 2, 1); // back again
    await settle();
    while (held.finish.length) {
      held.finish.shift()!();
      await settle();
    }
    expect(asked()).toContain(pages[1]);
    expect(asked()).toContain(pages[2]);
  });

  it('pages of another chapter waiting in line are not dropped', async () => {
    const held = holdDownloads();
    const other = Array.from({ length: 5 }, (_, i) => `https://cdn.test/next/${i}.jpg`);
    prefetchPages(pages, 0, 2, 1); // page 0 downloading, page 1 waiting
    await settle();
    prefetchPages(other, 0, 2, 1); // the next chapter queues behind
    prefetchPages(pages, 5, 1, 1); // reader jumps in the current chapter
    await settle();
    while (held.finish.length) {
      held.finish.shift()!();
      await settle();
    }
    expect(asked()).toEqual([pages[0], other[0], other[1], pages[5]]);
  });
});

describe('sources with very large pages', () => {
  it('download fewer at a time and look further ahead', () => {
    expect(prefetchPlan(true)).toBe(LARGE_IMAGES);
    expect(prefetchPlan(false)).toBe(NORMAL_IMAGES);
    expect(LARGE_IMAGES.parallel).toBeLessThan(PREFETCH_PARALLEL);
    expect(LARGE_IMAGES.ahead).toBeGreaterThan(PREFETCH_AHEAD);
  });
});

describe('nextChapterStep (how far to get the next chapter ready)', () => {
  it('does nothing while the start of the chapter is read', () => {
    expect(nextChapterStep(0, 20)).toBe('none');
    expect(nextChapterStep(8, 20)).toBe('none');
  });
  it('asks for the page list halfway', () => {
    expect(nextChapterStep(10, 20)).toBe('list');
    expect(nextChapterStep(16, 20)).toBe('list');
  });
  it('downloads the first pages in the last three pages', () => {
    expect(nextChapterStep(17, 20)).toBe('start');
    expect(nextChapterStep(18, 20)).toBe('start');
  });
  it('downloads a good start on the last page', () => {
    expect(nextChapterStep(19, 20)).toBe('more');
    expect(nextChapterStep(25, 20)).toBe('more'); // past the end counts too
  });
  it('works for short chapters', () => {
    expect(nextChapterStep(0, 3)).toBe('start');
    expect(nextChapterStep(0, 1)).toBe('more');
    expect(nextChapterStep(1, 5)).toBe('none');
  });
  it('does nothing before the pages are known', () => {
    expect(nextChapterStep(0, 0)).toBe('none');
  });
});

describe('data saver', () => {
  it('downloads only the next page or two, one at a time', () => {
    expect(prefetchPlan(false, true)).toBe(SAVER_IMAGES);
    expect(prefetchPlan(true, true)).toBe(SAVER_IMAGES); // even for a source with very large pictures
    expect(SAVER_IMAGES.ahead).toBeLessThan(PREFETCH_AHEAD);
    expect(SAVER_IMAGES.parallel).toBe(1);
  });
  it('is off by default', () => {
    expect(prefetchPlan(false)).toBe(NORMAL_IMAGES);
    expect(prefetchPlan(true)).toBe(LARGE_IMAGES);
  });
});
