/**
 * Finding out why the app closed on its own.
 *
 * A crash that ends the app (running out of memory, a native error) leaves no trace in JavaScript, so the app keeps a
 * small record on the phone and reads it the next time it starts:
 *  - a "session" that is marked clean when the app goes to the background; if the next start finds one that never was,
 *    the app ended unexpectedly, and the last things it did (breadcrumbs: the screen, the chapter and page being read,
 *    an update check running) say where;
 *  - the last few JavaScript errors, caught before the app closes.
 * Pure logic (no React, no storage) so it can be tested; src/store/diagnostics.ts keeps it on the phone.
 */

export const MAX_BREADCRUMBS = 25;
export const MAX_ERRORS = 5;

export interface Breadcrumb {
  at: number;
  text: string;
}

export interface SessionInfo {
  startedAt: number;
  version: string;
  /** Set when the app went to the background in the normal way. */
  clean: boolean;
  breadcrumbs: Breadcrumb[];
}

export interface ErrorInfo {
  at: number;
  message: string;
  stack?: string;
  /** True when it was the error that closed the app. */
  fatal: boolean;
}

export interface Diagnostics {
  session: SessionInfo | null;
  /** The newest session that ended without being marked clean (a crash, or the phone closing the app). */
  lastUnexpectedExit: (SessionInfo & { noticedAt: number }) | null;
  errors: ErrorInfo[];
}

export const emptyDiagnostics = (): Diagnostics => ({ session: null, lastUnexpectedExit: null, errors: [] });

/** Read what was saved, ignoring anything damaged. */
export function parseDiagnostics(raw: string | null | undefined): Diagnostics {
  try {
    const v = JSON.parse(raw ?? 'null') as Partial<Diagnostics> | null;
    if (!v || typeof v !== 'object') return emptyDiagnostics();
    const crumbs = (list: unknown): Breadcrumb[] =>
      Array.isArray(list)
        ? list
            .filter((b): b is Breadcrumb => !!b && typeof (b as Breadcrumb).text === 'string' && typeof (b as Breadcrumb).at === 'number')
            .slice(-MAX_BREADCRUMBS)
        : [];
    const session = (s: unknown): SessionInfo | null => {
      if (!s || typeof s !== 'object') return null;
      const x = s as Partial<SessionInfo>;
      if (typeof x.startedAt !== 'number') return null;
      return { startedAt: x.startedAt, version: typeof x.version === 'string' ? x.version : '?', clean: x.clean === true, breadcrumbs: crumbs(x.breadcrumbs) };
    };
    const last = session(v.lastUnexpectedExit);
    const noticedAt = (v.lastUnexpectedExit as { noticedAt?: unknown } | null)?.noticedAt;
    return {
      session: session(v.session),
      lastUnexpectedExit: last ? { ...last, noticedAt: typeof noticedAt === 'number' ? noticedAt : last.startedAt } : null,
      errors: Array.isArray(v.errors)
        ? v.errors
            .filter((e): e is ErrorInfo => !!e && typeof (e as ErrorInfo).message === 'string' && typeof (e as ErrorInfo).at === 'number')
            .slice(-MAX_ERRORS)
        : [],
    };
  } catch {
    return emptyDiagnostics();
  }
}

/** The app starts: a previous session that was never marked clean is kept as the last unexpected exit. */
export function startSession(d: Diagnostics, now: number, version: string): Diagnostics {
  const previous = d.session;
  const lastUnexpectedExit = previous && !previous.clean ? { ...previous, noticedAt: now } : d.lastUnexpectedExit;
  return { ...d, lastUnexpectedExit, session: { startedAt: now, version, clean: false, breadcrumbs: [] } };
}

/** The app went to the background in the normal way. */
export function markClean(d: Diagnostics): Diagnostics {
  return d.session ? { ...d, session: { ...d.session, clean: true } } : d;
}

/** The app is in use again after being in the background: it counts as running (not clean) until it goes back. */
export function markRunning(d: Diagnostics): Diagnostics {
  return d.session ? { ...d, session: { ...d.session, clean: false } } : d;
}

export function addBreadcrumb(d: Diagnostics, text: string, now: number): Diagnostics {
  if (!d.session) return d;
  const last = d.session.breadcrumbs[d.session.breadcrumbs.length - 1];
  if (last && last.text === text) return d; // the same thing again adds nothing
  const breadcrumbs = [...d.session.breadcrumbs, { at: now, text: text.slice(0, 200) }].slice(-MAX_BREADCRUMBS);
  return { ...d, session: { ...d.session, breadcrumbs } };
}

export function addError(d: Diagnostics, error: unknown, now: number, fatal = false): Diagnostics {
  const message = error instanceof Error ? error.message : String(error);
  const stack = error instanceof Error ? error.stack?.split('\n').slice(0, 12).join('\n') : undefined;
  const entry: ErrorInfo = { at: now, message: message.slice(0, 500), ...(stack ? { stack } : {}), fatal };
  return { ...d, errors: [...d.errors, entry].slice(-MAX_ERRORS) };
}

const clock = (t: number) => new Date(t).toISOString().replace('T', ' ').slice(0, 19);

/** A text to read or paste: what the app was doing when it last ended unexpectedly, and the recent errors. */
export function formatReport(d: Diagnostics): string {
  const lines: string[] = [];
  const exit = d.lastUnexpectedExit;
  if (exit) {
    lines.push(`The app ended unexpectedly. Noticed at ${clock(exit.noticedAt)} (it had started at ${clock(exit.startedAt)}, version ${exit.version}).`);
    lines.push('Its last actions, oldest first:');
    if (exit.breadcrumbs.length === 0) lines.push('  (nothing was recorded)');
    for (const b of exit.breadcrumbs) lines.push(`  ${clock(b.at).slice(11)}  ${b.text}`);
  } else {
    lines.push('The app has not ended unexpectedly since this record began.');
  }
  if (d.errors.length > 0) {
    lines.push('');
    lines.push('Recent errors:');
    for (const e of d.errors) {
      lines.push(`  ${clock(e.at)}${e.fatal ? ' (closed the app)' : ''}: ${e.message}`);
      if (e.stack) lines.push(...e.stack.split('\n').slice(0, 6).map((s) => `    ${s.trim()}`));
    }
  }
  return lines.join('\n');
}
