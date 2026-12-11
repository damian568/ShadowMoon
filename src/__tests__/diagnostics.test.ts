import {
  MAX_BREADCRUMBS,
  MAX_ERRORS,
  MAX_PROBLEMS,
  addBreadcrumb,
  addError,
  addNote,
  addProblem,
  removeProblem,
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

describe('saved problems', () => {
  const started = () => startSession(emptyDiagnostics(), T0, '1.8.0');

  it('saves a problem with the app version and the time', () => {
    const d = addProblem(started(), { kind: 'load', title: 'Chapter list did not load', detail: 'timeout' }, T0 + 5);
    expect(d.problems).toEqual([{ kind: 'load', title: 'Chapter list did not load', detail: 'timeout', firstAt: T0 + 5, at: T0 + 5, count: 1, version: '1.8.0' }]);
  });

  it('the same problem again is counted and moves to the newest, a different one is added', () => {
    let d = addProblem(started(), { kind: 'picture', title: 'A picture would not load' }, 1);
    d = addProblem(d, { kind: 'load', title: 'Search did not work' }, 2);
    d = addProblem(d, { kind: 'picture', title: 'A picture would not load' }, 3);
    expect(d.problems.map((p) => p.title)).toEqual(['Search did not work', 'A picture would not load']);
    expect(d.problems[1]).toMatchObject({ count: 2, firstAt: 1, at: 3 });
  });

  it('keeps only the newest MAX_PROBLEMS, ignores an empty title and cuts long text', () => {
    let d = started();
    for (let i = 0; i < MAX_PROBLEMS + 5; i++) d = addProblem(d, { kind: 'load', title: `p${i}` }, i);
    expect(d.problems).toHaveLength(MAX_PROBLEMS);
    expect(d.problems[0].title).toBe('p5');
    expect(addProblem(d, { kind: 'load', title: '   ' }, 1)).toBe(d);
    expect(addProblem(started(), { kind: 'load', title: 'x'.repeat(500), detail: 'y'.repeat(5000) }, 1).problems[0]).toMatchObject({
      title: 'x'.repeat(200),
      detail: 'y'.repeat(1000),
    });
  });

  it('a slow load is one problem however long it took: counted, with the latest time', () => {
    let d = addProblem(started(), { kind: 'slow', title: 'Chapter pictures (Asura) was slow', detail: 'Took 9 s' }, 1);
    d = addProblem(d, { kind: 'slow', title: 'Chapter pictures (Asura) was slow', detail: 'Took 21 s' }, 2);
    expect(d.problems).toHaveLength(1);
    expect(d.problems[0]).toMatchObject({ count: 2, firstAt: 1, at: 2, detail: 'Took 21 s' });
    expect(formatReport(d)).toMatch(/\[Slow\] Chapter pictures \(Asura\) was slow \(x2\)/);
  });

  it('low memory is saved and survives reading back', () => {
    const d = addProblem(started(), { kind: 'memory', title: 'The phone reported low memory' }, 1);
    expect(parseDiagnostics(JSON.stringify(d)).problems[0].kind).toBe('memory');
  });

  it('removes one problem', () => {
    let d = addProblem(started(), { kind: 'load', title: 'a' }, 1);
    d = addProblem(d, { kind: 'load', title: 'b' }, 2);
    expect(removeProblem(d, d.problems[0]).problems.map((p) => p.title)).toEqual(['b']);
  });

  it('a note keeps what the app was doing just before', () => {
    let d = addBreadcrumb(started(), 'screen /library', T0 + 1);
    d = addBreadcrumb(d, 'reading Asura, chapter 3, page 2 of 9', T0 + 2);
    d = addNote(d, 'Chapter 3 shows blank pages', T0 + 3);
    expect(d.problems[0]).toMatchObject({ kind: 'note', title: 'Chapter 3 shows blank pages' });
    expect(d.problems[0].detail).toBe('Just before: screen /library → reading Asura, chapter 3, page 2 of 9');
  });

  it('an unexpected exit is saved as a problem, with its own version and last action; a clean one is not', () => {
    let d = startSession(emptyDiagnostics(), T0, '1.7.0');
    d = addBreadcrumb(d, 'reading Manhwa18, chapter 12', T0 + 1);
    d = startSession(d, T0 + 1000, '1.8.0');
    expect(d.problems).toHaveLength(1);
    expect(d.problems[0]).toMatchObject({ kind: 'crash', version: '1.7.0', detail: 'Last thing it was doing: reading Manhwa18, chapter 12' });
    expect(d.session?.version).toBe('1.8.0');
    expect(startSession(markClean(d), T0 + 2000, '1.8.0').problems).toHaveLength(1);
  });

  it('an error is saved as a problem too', () => {
    const d = addError(started(), new Error('undefined is not a function'), T0, true);
    expect(d.problems[0]).toMatchObject({ kind: 'error', title: 'Error that closed the app: undefined is not a function' });
  });

  it('round-trips and ignores damaged problems', () => {
    const d = addProblem(started(), { kind: 'update', title: 'Update check failed', detail: 'x' }, 5);
    expect(parseDiagnostics(JSON.stringify(d))).toEqual(d);
    const text = JSON.stringify({ problems: [{ kind: 'nope', title: 'a', at: 1, firstAt: 1, count: 1 }, { kind: 'load', title: 5 }, { kind: 'load', title: 'ok', at: 1, firstAt: 1, count: 2 }] });
    expect(parseDiagnostics(text).problems).toEqual([{ kind: 'load', title: 'ok', at: 1, firstAt: 1, count: 2, version: '?' }]);
    expect(parseDiagnostics('{"errors":[]}').problems).toEqual([]); // saved before problems existed
  });

  it('is part of the report, newest first, with counts', () => {
    let d = addProblem(started(), { kind: 'picture', title: 'A picture would not load (Asura)', detail: 'asura:/x, chapter 4' }, T0 + 1);
    d = addProblem(d, { kind: 'picture', title: 'A picture would not load (Asura)', detail: 'asura:/x, chapter 4' }, T0 + 2);
    d = addNote(d, 'Blank page', T0 + 3);
    const text = formatReport(d);
    expect(text).toMatch(/Saved problems \(2\)/);
    expect(text.indexOf('[My note] Blank page')).toBeLessThan(text.indexOf('[Pictures] A picture would not load'));
    expect(text).toMatch(/\(x2\)/);
    expect(text).toMatch(/asura:\/x, chapter 4/);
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
