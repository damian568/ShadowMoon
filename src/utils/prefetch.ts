import { Image } from 'expo-image';

/** How many pages ahead of the one being read are downloaded in advance. */
export const PREFETCH_AHEAD = 4;
/** How many pages are downloaded at the same time. */
export const PREFETCH_PARALLEL = 4;

/**
 * Some sources send each page as a very large file (several MB, see `largeImages` in src/providers/types.ts). Fetching
 * many of those at once only splits the connection between them, so the page being read arrives later. Such sources
 * download fewer pages at the same time (the nearest one first, finishing sooner) and look further ahead.
 */
export const LARGE_IMAGES = { ahead: 8, parallel: 2 } as const;
export const NORMAL_IMAGES = { ahead: PREFETCH_AHEAD, parallel: PREFETCH_PARALLEL } as const;

/** Data saver is on: only the next page or two, one at a time, so pictures that may never be read do not use the data. */
export const SAVER_IMAGES = { ahead: 2, parallel: 1 } as const;

/** How far ahead and how many at once, for a source with large pages or not, and for data saver. */
export const prefetchPlan = (largeImages: boolean, dataSaver = false) =>
  dataSaver ? SAVER_IMAGES : largeImages ? LARGE_IMAGES : NORMAL_IMAGES;

// Addresses already asked for, so scrolling back and forth never downloads the same page twice.
const requested = new Set<string>();
const MAX_REMEMBERED = 600;

/** Pages waiting for a free slot, nearest first. `group` is the chapter they belong to. */
let queue: { url: string; group: string }[] = [];
let running = 0;

function pump(parallel: number) {
  while (running < parallel && queue.length > 0) {
    const { url } = queue.shift()!;
    running++;
    const forget = () => requested.delete(url);
    Image.prefetch([url], 'disk')
      .then((ok) => {
        if (!ok) forget();
      })
      .catch(forget)
      .finally(() => {
        running--;
        pump(parallel);
      });
  }
}

/**
 * Download `count` pages starting at `from` into the disk cache (not into memory), so they are ready when the reader
 * scrolls to them. At most `parallel` download at the same time, nearest page first. Pages already requested are
 * skipped; ones that fail are forgotten so a later call tries again. Pages of the same chapter that are still waiting
 * but are no longer ahead of the reader (it jumped) are dropped instead of downloaded.
 */
export function prefetchPages(pages: readonly string[], from: number, count: number = PREFETCH_AHEAD, parallel: number = PREFETCH_PARALLEL): void {
  const start = Math.max(0, from);
  const wanted = pages.slice(start, start + count).filter(Boolean);
  const group = pages[0] ?? '';

  // The reader moved on: pages of this chapter that are still waiting and are no longer wanted are not downloaded.
  const keep = new Set(wanted);
  queue = queue.filter((item) => {
    if (item.group !== group || keep.has(item.url)) return true;
    requested.delete(item.url);
    return false;
  });

  const fresh = wanted.filter((u) => !requested.has(u));
  if (fresh.length === 0) return;
  if (requested.size > MAX_REMEMBERED) requested.clear();
  for (const url of fresh) {
    requested.add(url);
    queue.push({ url, group });
  }
  pump(parallel);
}

/**
 * How far to get the NEXT chapter ready, from how far through this one the reader is:
 *  - 'list':  halfway: ask for the next chapter's page list (one small request);
 *  - 'start': in the last three pages: also download its first pages;
 *  - 'more':  on the last page: the reader is done, so download a good start of the next chapter.
 * Each step includes the earlier ones; asking again for what is already there costs nothing.
 */
export type NextChapterStep = 'none' | 'list' | 'start' | 'more';
export function nextChapterStep(page: number, total: number): NextChapterStep {
  if (total <= 0) return 'none';
  if (page >= total - 1) return 'more';
  if (page >= total - 3) return 'start';
  if (page >= Math.floor(total / 2)) return 'list';
  return 'none';
}

/** For tests: forget what was already requested and what is waiting. */
export function _resetPrefetch() {
  requested.clear();
  queue = [];
  running = 0;
}
