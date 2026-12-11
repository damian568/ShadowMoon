import {
  MAX_BREADCRUMBS,
  MAX_ERRORS,
  addBreadcrumb,
  addError,
  emptyDiagnostics,
  formatReport,
  markClean,
  markRunning,
  parseDiagnostics,
  startSession,
} from '../utils/diagnostics';

const T0 = Date.parse('2026-12-11T10:00:00Z');

describe('sessions', () => {
  it('the first start has no unexpected exit', () => {
    const d = startSession(emptyDiagnostics(), T0, '1.7.0');
    expect(d.session).toMatchObject({ startedAt: T0, version: '1.7.0', clean: false });
    expect(d.lastUnexpectedExit).toBeNull();
  });

  it('a session that went to the background normally is not a crash', () => {
    let d = startSession(emptyDiagnostics(), T0, '1.7.0');
    d = markClean(d);
    d = startSession(d, T0 + 60_000, '1.7.0');
    expect(d.lastUnexpectedExit).toBeNull();
  });

  it('a session that was never marked clean is kept as the unexpected exit, with what it was doing', () => {
    let d = startSession(emptyDiagnostics(), T0, '1.6.5');
    d = addBreadcrumb(d, 'reading Manhwa18, chapter 12, page 3 of 13', T0 + 5000);
    const next = startSession(d, T0 + 120_000, '1.6.5'); // started again without ever going to the background cleanly
    expect(next.lastUnexpectedExit).toMatchObject({ startedAt: T0, noticedAt: T0 + 120_000 });
    expect(next.lastUnexpectedExit?.breadcrumbs.map((b) => b.text)).toEqual(['reading Manhwa18, chapter 12, page 3 of 13']);
    expect(next.session?.breadcrumbs).toEqual([]); // the new session starts empty
  });

  it('keeps the last unexpected exit through later clean sessions', () => {
    let d = startSession(emptyDiagnostics(), T0, 'v');
    d = startSession(d, T0 + 1000, 'v'); // the first ended unexpectedly
    d = markClean(d);
    d = startSession(d, T0 + 2000, 'v');
    expect(d.lastUnexpectedExit?.startedAt).toBe(T0);
  });

  it('coming back to the app counts as running again until it leaves again', () => {
    let d = startSession(emptyDiagnostics(), T0, 'v');
    d = markClean(d);
    expect(d.session?.clean).toBe(true);
    d = markRunning(d);
    expect(d.session?.clean).toBe(false);
    // killed while in use after coming back: the next start notices
    expect(startSession(d, T0 + 1, 'v').lastUnexpectedExit).not.toBeNull();
  });

  it('does nothing before a session exists', () => {
    expect(markClean(emptyDiagnostics()).session).toBeNull();
    expect(addBreadcrumb(emptyDiagnostics(), 'x', T0).session).toBeNull();
  });
});

describe('breadcrumbs', () => {
  it('keeps only the latest ones, oldest dropped first', () => {
    let d = startSession(emptyDiagnostics(), T0, 'v');
    for (let i = 0; i < MAX_BREADCRUMBS + 10; i++) d = addBreadcrumb(d, `step ${i}`, T0 + i);
    const texts = d.session!.breadcrumbs.map((b) => b.text);
    expect(texts).toHaveLength(MAX_BREADCRUMBS);
    expect(texts[0]).toBe('step 10');
    expect(texts[texts.length - 1]).toBe(`step ${MAX_BREADCRUMBS + 9}`);
  });

  it('the same note twice in a row is kept once, and a long note is cut', () => {
    let d = startSession(emptyDiagnostics(), T0, 'v');
    d = addBreadcrumb(d, 'screen /', T0);
    d = addBreadcrumb(d, 'screen /', T0 + 1);
    d = addBreadcrumb(d, 'x'.repeat(500), T0 + 2);
    expect(d.session!.breadcrumbs).toHaveLength(2);
    expect(d.session!.breadcrumbs[1].text).toHaveLength(200);
  });
});

describe('errors', () => {
  it('records the message and the top of the stack, and keeps the latest few', () => {
    let d = emptyDiagnostics();
    for (let i = 0; i < MAX_ERRORS + 3; i++) d = addError(d, new Error(`boom ${i}`), T0 + i, i === MAX_ERRORS + 2);
    expect(d.errors).toHaveLength(MAX_ERRORS);
    expect(d.errors[d.errors.length - 1]).toMatchObject({ message: `boom ${MAX_ERRORS + 2}`, fatal: true });
    expect(d.errors[0].message).toBe('boom 3');
    expect(d.errors[0].stack).toContain('Error: boom 3');
  });

  it('accepts something that is not an Error', () => {
    expect(addError(emptyDiagnostics(), 'plain text', T0).errors[0].message).toBe('plain text');
    expect(addError(emptyDiagnostics(), { code: 5 }, T0).errors[0].message).toBe('[object Object]');
  });
});

describe('saving and reading back', () => {
  it('round-trips', () => {
    let d = startSession(emptyDiagnostics(), T0, '1.7.0');
    d = addBreadcrumb(d, 'screen /library', T0 + 1);
    d = addError(startSession(d, T0 + 2, '1.7.0'), new Error('x'), T0 + 3);
    expect(parseDiagnostics(JSON.stringify(d))).toEqual(d);
  });

  it('ignores damaged data', () => {
    expect(parseDiagnostics('not json')).toEqual(emptyDiagnostics());
    expect(parseDiagnostics(null)).toEqual(emptyDiagnostics());
    expect(parseDiagnostics('{"session":"x","errors":[1,{"message":5}],"lastUnexpectedExit":{"startedAt":"no"}}')).toEqual(emptyDiagnostics());
  });
});

describe('formatReport', () => {
  it('says what the app was doing when it ended unexpectedly', () => {
    let d = startSession(emptyDiagnostics(), T0, '1.6.5');
    d = addBreadcrumb(d, 'screen /reader/abc', T0 + 1000);
    d = addBreadcrumb(d, 'reading Manhwa18, chapter 12, page 3 of 13, vertical mode', T0 + 2000);
    d = startSession(d, T0 + 99_000, '1.6.5');
    const text = formatReport(d);
    expect(text).toMatch(/ended unexpectedly/);
    expect(text).toMatch(/version 1\.6\.5/);
    expect(text).toMatch(/reading Manhwa18, chapter 12, page 3 of 13/);
    expect(text.indexOf('screen /reader/abc')).toBeLessThan(text.indexOf('reading Manhwa18'));
  });

  it('is calm when nothing went wrong, and lists recent errors', () => {
    expect(formatReport(startSession(emptyDiagnostics(), T0, 'v'))).toMatch(/has not ended unexpectedly/);
    const withError = addError(emptyDiagnostics(), new Error('undefined is not a function'), T0, true);
    expect(formatReport(withError)).toMatch(/closed the app\): undefined is not a function/);
  });
});
