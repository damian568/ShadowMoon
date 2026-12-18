/**
 * Days and times for anime: the weekly calendar (Monday to Sunday, in the phone's own time zone), countdowns to the
 * next episode, release dates, and "stopped at 12:34" inside an episode. Pure functions, so they can be tested.
 */

export const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const;
export const DAY_MS = 24 * 3600 * 1000;

/** Midnight at the start of the Monday of the week `ms` falls in (local time). */
export function weekStart(ms: number): number {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  const sinceMonday = (d.getDay() + 6) % 7; // getDay(): Sunday = 0
  d.setDate(d.getDate() - sinceMonday);
  return d.getTime();
}

/** The same week moved by `weeks` (handles summer-time changes, unlike adding 7 × 24 h). */
export function addWeeks(startMs: number, weeks: number): number {
  const d = new Date(startMs);
  d.setDate(d.getDate() + weeks * 7);
  return d.getTime();
}

/** 0 = Monday … 6 = Sunday, for a time in unix seconds (local time). */
export const weekdayOf = (sec: number): number => (new Date(sec * 1000).getDay() + 6) % 7;

/** Split items into the seven days of the week, Monday first, keeping their order. */
export function groupByWeekday<T extends { airingAt: number }>(items: readonly T[]): T[][] {
  const days: T[][] = [[], [], [], [], [], [], []];
  for (const item of items) days[weekdayOf(item.airingAt)].push(item);
  return days;
}

/** "17:30" (or "5:30 PM", as the phone is set), for a time in unix seconds. */
export const clockTime = (sec: number): string =>
  new Date(sec * 1000).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });

/** "Saturday 17:30" */
export const dayAndTime = (sec: number): string => `${WEEKDAYS[weekdayOf(sec)]} ${clockTime(sec)}`;

/** "in 2d 4h", "in 35m", "now" or "3h ago", between a time (unix seconds) and now. */
export function countdown(sec: number, nowMs: number): string {
  const diff = Math.round(sec - nowMs / 1000);
  const abs = Math.abs(diff);
  const d = Math.floor(abs / 86400);
  const h = Math.floor((abs % 86400) / 3600);
  const m = Math.floor((abs % 3600) / 60);
  const text = d > 0 ? `${d}d ${h}h` : h > 0 ? `${h}h ${m}m` : `${m}m`;
  if (abs < 60) return 'now';
  return diff > 0 ? `in ${text}` : `${text} ago`;
}

/** "18 Dec" for a day of the calendar week. */
export const shortDay = (ms: number): string => new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

/** "5 Apr 2025", "Apr 2025" or "2025" from AniList's partial dates; null when the year is unknown. */
export function fuzzyDateText(d: { year: number | null; month: number | null; day: number | null } | null | undefined): string | null {
  if (!d?.year) return null;
  if (!d.month) return String(d.year);
  const date = new Date(d.year, d.month - 1, d.day ?? 1);
  return date.toLocaleDateString(undefined, d.day ? { day: 'numeric', month: 'short', year: 'numeric' } : { month: 'short', year: 'numeric' });
}

/** "2026-12-18" -> "18 Dec 2026". */
export function dayText(day: string | undefined | null): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day ?? '');
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

/** Whether "2026-12-18" is a real calendar day. */
export function isValidDay(day: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day.trim());
  if (!m) return false;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return d.getFullYear() === Number(m[1]) && d.getMonth() === Number(m[2]) - 1 && d.getDate() === Number(m[3]);
}

/** 754 -> "12:34", 3723 -> "1:02:03". */
export function clockOfSeconds(total: number): string {
  const s = Math.max(0, Math.round(total));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${m}:${pad(sec)}`;
}

/** "12:34" -> 754, "1:02:03" -> 3723, "12" -> 720 (minutes). Null when it is not a time. */
export function secondsOfClock(text: string): number | null {
  const t = text.trim();
  if (/^\d{1,3}$/.test(t)) return Number(t) * 60;
  const m = /^(?:(\d{1,2}):)?(\d{1,3}):(\d{1,2})$/.exec(t);
  if (!m) return null;
  const [h, min, sec] = [Number(m[1] ?? 0), Number(m[2]), Number(m[3])];
  if (sec >= 60 || (m[1] !== undefined && min >= 60)) return null;
  return h * 3600 + min * 60 + sec;
}
