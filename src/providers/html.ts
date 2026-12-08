/**
 * Shared plumbing for providers that read a website's public HTML instead of an API.
 * Requests are throttled and bot-protection pages are reported clearly instead of being parsed.
 */
import { parse, type HTMLElement } from 'node-html-parser';

import { foregroundInFlight } from '../utils/foreground';
import { REQUEST_TIMEOUT_MS, TimeoutError, withDeadline } from '../utils/net';

const HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
  Accept: 'text/html,application/xhtml+xml',
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Be polite: at most ~2 requests per second to any one website. Each website has its own limit, so a slow or busy
// site (for example one that is building a list of all its titles) never makes the others wait in line.
const MIN_GAP = 500;
const nextSlot = new Map<string, number>();
/** When the last request to a website actually went out. */
const lastSent = new Map<string, number>();
const originOf = (url: string) => url.match(/^https?:\/\/[^/?#]+/i)?.[0].toLowerCase() ?? '';
async function throttle(url: string) {
  const site = originOf(url);
  const now = Date.now();
  // Requests to one website wait in a line. When the user is waiting for something (see src/utils/foreground.ts), the
  // request does not stand behind the update check's: it goes out as soon as the gap after the last request allows.
  const start = foregroundInFlight()
    ? Math.max(now, (lastSent.get(site) ?? 0) + MIN_GAP)
    : Math.max(now, nextSlot.get(site) ?? 0);
  nextSlot.set(site, Math.max(nextSlot.get(site) ?? 0, start + MIN_GAP));
  if (start > now) await sleep(start - now);
  lastSent.set(site, Math.max(lastSent.get(site) ?? 0, Date.now()));
}

// A page asked for again within a short while is not downloaded again. A title screen asks for the same page twice (the
// details, then the chapter list), and that second download used to wait its turn behind the first for nothing.
// Pages being downloaded are shared too, so two asks at the same moment make one request. Failures are never kept.
const PAGE_TTL_MS = 30 * 1000;
const PAGE_CACHE_MAX = 40;
const pageCache = new Map<string, { at: number; text: Promise<string> }>();

/** Forget the saved pages (a manual refresh must see what the website has now). */
export function clearPageCache() {
  pageCache.clear();
}

/**
 * Fetch a page as text. Pass `form` to submit a plain HTML form (POST, as a browser does for a site's search box).
 * Ordinary page requests are kept for a short while (see above); form submissions never are.
 */
export async function getHtmlText(url: string, siteName: string, attempt = 0, form?: Record<string, string>): Promise<string> {
  if (form || attempt > 0) return loadHtmlText(url, siteName, attempt, form);
  const hit = pageCache.get(url);
  if (hit && Date.now() - hit.at < PAGE_TTL_MS) return hit.text;
  const entry = { at: Date.now(), text: loadHtmlText(url, siteName, 0) };
  pageCache.set(url, entry);
  if (pageCache.size > PAGE_CACHE_MAX) pageCache.delete(pageCache.keys().next().value as string);
  entry.text.catch(() => {
    if (pageCache.get(url) === entry) pageCache.delete(url); // a failed request is tried again next time
  });
  return entry.text;
}

async function loadHtmlText(url: string, siteName: string, attempt: number, form?: Record<string, string>): Promise<string> {
  await throttle(url);
  let res: Response;
  try {
    // A website that never answers ends with an error after a while, instead of leaving the screen loading for ever.
    res = await withDeadline(REQUEST_TIMEOUT_MS, (signal) =>
      fetch(
        url,
        form
          ? {
              method: 'POST',
              headers: { ...HEADERS, 'Content-Type': 'application/x-www-form-urlencoded' },
              body: new URLSearchParams(form).toString(),
              signal,
            }
          : { headers: HEADERS, signal },
      ),
    );
  } catch (e) {
    if (e instanceof TimeoutError) throw new Error(`${siteName} took too long to answer. Try again.`);
    throw new Error('Network error — check your internet connection.');
  }
  if ((res.status === 429 || res.status >= 500) && attempt < 2) {
    await sleep(1500 * (attempt + 1));
    return loadHtmlText(url, siteName, attempt + 1, form);
  }
  if (res.status === 404) throw new Error(`Not found on ${siteName}.`);
  if (res.status === 403 || res.status === 503) {
    throw new Error(`${siteName} blocked the request (bot protection). Try again later or switch source.`);
  }
  if (!res.ok) throw new Error(`${siteName} request failed (${res.status})`);
  const body = await res.text();
  if (/<title>\s*Just a moment/i.test(body)) {
    throw new Error(`${siteName} is showing a bot check. Try again later or switch source.`);
  }
  return body;
}

export async function getHtml(url: string, siteName: string): Promise<HTMLElement> {
  return parse(await getHtmlText(url, siteName));
}

/** Submit a site's search form (POST) and read the page it answers with. */
export async function postHtml(url: string, form: Record<string, string>, siteName: string): Promise<HTMLElement> {
  return parse(await getHtmlText(url, siteName, 0, form));
}

export const text = (el: HTMLElement | null | undefined) => (el ? el.text.replace(/\s+/g, ' ').trim() : '');

export function imgUrl(img: HTMLElement | null | undefined): string {
  if (!img) return '';
  const raw =
    img.getAttribute('data-src') ||
    img.getAttribute('data-lazy-src') ||
    img.getAttribute('src') ||
    (img.getAttribute('srcset') ?? '').split(/\s+/)[0] ||
    '';
  const url = raw.trim();
  if (!url || url.startsWith('data:')) return '';
  return url.startsWith('//') ? `https:${url}` : url;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/**
 * Reads dates written like "Nov. 5, 2026, 3:38 a.m.", "July 15, 2026, 5:31 p.m." or "Nov 5, 2026" (as UTC).
 * Returns null when the text is not that form. (Date.parse cannot be trusted for these on every JS engine.)
 */
export function parseSiteDate(raw: string): string | null {
  const m = raw.match(/([A-Za-z]{3,9})\.?\s+(\d{1,2}),\s+(\d{4})(?:,\s+(\d{1,2})(?::(\d{2}))?\s*([ap])\.?m\.?)?/i);
  if (!m) return null;
  const month = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase());
  if (month < 0) return null;
  let hour = m[4] ? Number(m[4]) % 12 : 0;
  if (m[6] && m[6].toLowerCase() === 'p') hour += 12;
  return new Date(Date.UTC(Number(m[3]), month, Number(m[2]), hour, Number(m[5] ?? 0))).toISOString();
}

/** "5 mins ago" / "2 days ago" / "March 3, 2024" -> ISO string (falls back to now). */
export function parseReleaseDate(raw: string): string {
  const s = raw.trim().toLowerCase();
  const rel = s.match(/(\d+)\s*(sec|min|hour|day|week|month|year)/);
  if (rel) {
    const unit: Record<string, number> = { sec: 1e3, min: 6e4, hour: 36e5, day: 864e5, week: 6048e5, month: 2592e6, year: 31536e6 };
    return new Date(Date.now() - Number(rel[1]) * unit[rel[2]]).toISOString();
  }
  if (s.includes('yesterday')) return new Date(Date.now() - 864e5).toISOString();
  const t = Date.parse(raw);
  return Number.isNaN(t) ? new Date().toISOString() : new Date(t).toISOString();
}
