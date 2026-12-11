/**
 * Finding out why the app closed on its own.
 *
 * A crash that ends the app (running out of memory, a native error) leaves no trace in JavaScript, so the app keeps a
 * small record on the phone and reads it the next time it starts:
 *  - a "session" that is marked clean when the app goes to the background; if the next start finds one that never was,
 *    the app ended unexpectedly, and the last things it did (breadcrumbs: the screen, the chapter and page being read,
 *    an update check running) say where;
 *  - the last few JavaScript errors, caught before the app closes;
 *  - a list of saved problems (failed loads, pictures that would not show, failed update checks, errors, crashes and
 *    the user's own notes), kept until cleared so they can be fixed later.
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

/** How many saved problems are kept; the oldest go first. */
export const MAX_PROBLEMS = 150;

export type ProblemKind = 'load' | 'slow' | 'picture' | 'update' | 'error' | 'crash' | 'memory' | 'note';

/** A load that takes this long is saved as slow (Settings → Diagnostics). */
export const SLOW_LOAD_MS = 8000;
/** A page picture that takes this long to appear is saved as slow. */
export const SLOW_PICTURE_MS = 10_000;
/** One title's chapter list in the update check. */
export const SLOW_CHAPTERS_MS = 15_000;

/**
 * One saved problem. The same problem happening again is not added twice: it is counted (and moves to the newest).
 * `note` ones are written by the user ("Add a note"), with what the app was doing at that moment.
 */
export interface Problem {
  kind: ProblemKind;
  title: string;
  detail?: string;
  firstAt: number;
  at: number;
  count: number;
  version: string;
}

export interface Diagnostics {
  session: SessionInfo | null;
  /** The newest session that ended without being marked clean (a crash, or the phone closing the app). */
  lastUnexpectedExit: (SessionInfo & { noticedAt: number }) | null;
  errors: ErrorInfo[];
  /** Everything that went wrong (and the user's notes), kept until cleared so it can be fixed later. */
  problems: Problem[];
}

export const emptyDiagnostics = (): Diagnostics => ({ session: null, lastUnexpectedExit: null, errors: [], problems: [] });

export const problemKindLabel: Record<ProblemKind, string> = {
  load: 'Did not load',
  slow: 'Slow',
  picture: 'Pictures',
  update: 'Update check',
  error: 'Error',
  crash: 'App closed',
  memory: 'Low memory',
  note: 'My note',
};

/** Every kind there is (read back from storage, so a kind added here can never be dropped by mistake). */
const KINDS = Object.keys(problemKindLabel) as ProblemKind[];

/** Save a problem. The same one again (same kind, title and detail) is counted instead of added. */
export function addProblem(d: Diagnostics, p: { kind: ProblemKind; title: string; detail?: string }, now: number): Diagnostics {
  const title = p.title.trim().slice(0, 200);
  if (!title) return d;
  const detail = p.detail?.trim().slice(0, 1000) || undefined;
  // A slow load is the same problem whatever time it took, so it matches on its title and shows the latest time.
  const same = d.problems.find((x) => x.kind === p.kind && x.title === title && (p.kind === 'slow' || x.detail === detail));
  const rest = same ? d.problems.filter((x) => x !== same) : d.problems;
  const entry: Problem = same
    ? { ...same, at: now, count: same.count + 1, ...(p.kind === 'slow' ? { detail } : {}) }
    : { kind: p.kind, title, ...(detail ? { detail } : {}), firstAt: now, at: now, count: 1, version: d.session?.version ?? '?' };
  return { ...d, problems: [...rest, entry].slice(-MAX_PROBLEMS) };
}

/** Remove one saved problem. */
export function removeProblem(d: Diagnostics, problem: Problem): Diagnostics {
  return { ...d, problems: d.problems.filter((x) => x !== problem) };
}

/** A note by the user, with the last things the app did (so it is clear where they were). */
export function addNote(d: Diagnostics, text: string, now: number): Diagnostics {
  const doing = (d.session?.breadcrumbs ?? []).slice(-5).map((b) => b.text);
  return addProblem(d, { kind: 'note', title: text, detail: doing.length ? `Just before: ${doing.join(' → ')}` : undefined }, now);
}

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
    const isProblem = (p: unknown): p is Problem => {
      const x = p as Problem | null;
      return (
        !!x &&
        KINDS.includes(x.kind) &&
        typeof x.title === 'string' &&
        typeof x.at === 'number' &&
        typeof x.firstAt === 'number' &&
        typeof x.count === 'number'
      );
    };
    return {
      session: session(v.session),
      lastUnexpectedExit: last ? { ...last, noticedAt: typeof noticedAt === 'number' ? noticedAt : last.startedAt } : null,
      errors: Array.isArray(v.errors)
        ? v.errors
            .filter((e): e is ErrorInfo => !!e && typeof (e as ErrorInfo).message === 'string' && typeof (e as ErrorInfo).at === 'number')
            .slice(-MAX_ERRORS)
        : [],
      problems: Array.isArray(v.problems)
        ? v.problems.filter(isProblem).map((p) => ({ ...p, version: typeof p.version === 'string' ? p.version : '?' })).slice(-MAX_PROBLEMS)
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
  const started = { ...d, lastUnexpectedExit, session: { startedAt: now, version, clean: false, breadcrumbs: [] } };
  if (!previous || previous.clean) return started;
  // The app ended without going to the background: keep it among the saved problems, with the last thing it was doing.
  const last = previous.breadcrumbs[previous.breadcrumbs.length - 1];
  const withVersion = { ...started, session: { ...started.session, version: previous.version } }; // the problem belongs to the old version
  const saved = addProblem(
    withVersion,
    { kind: 'crash', title: 'The app closed unexpectedly', detail: last ? `Last thing it was doing: ${last.text}` : undefined },
    now,
  );
  return { ...saved, session: started.session };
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
  const next = { ...d, errors: [...d.errors, entry].slice(-MAX_ERRORS) };
  return addProblem(
    next,
    { kind: 'error', title: `${fatal ? 'Error that closed the app: ' : 'Error: '}${message.slice(0, 150)}`, detail: stack?.split('\n').slice(0, 5).join('\n') },
    now,
  );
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
  if (d.problems.length > 0) {
    lines.push('');
    lines.push(`Saved problems (${d.problems.length}), newest first:`);
    for (const p of [...d.problems].reverse()) {
      lines.push(`  [${problemKindLabel[p.kind]}] ${p.title}${p.count > 1 ? ` (x${p.count})` : ''}`);
      lines.push(`    ${clock(p.at)}, version ${p.version}${p.count > 1 ? `, first seen ${clock(p.firstAt)}` : ''}`);
      if (p.detail) lines.push(...p.detail.split('\n').map((s) => `    ${s.trim()}`));
    }
  }
  return lines.join('\n');
}
