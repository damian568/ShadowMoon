import { entriesToUpload, pendingOf } from '../sync/merge';
import { parseStored, reviveEntry, serializeState } from '../store/persist';
import { DEFAULT_SETTINGS, type LibraryEntry, type State } from '../store/reducer';

const entry = (over: Partial<LibraryEntry> = {}): LibraryEntry => ({
  id: 'm1',
  title: 'One',
  coverUrl: '',
  type: 'manhwa',
  favorite: true,
  status: 'reading',
  readChapters: ['1', '2'],
  readLog: { 1: 10, 2: 11 },
  totalChapters: 5,
  newChapters: 0,
  addedAt: 1,
  ...over,
});

const state = (...entries: LibraryEntry[]): State => ({
  hydrated: true,
  entries: Object.fromEntries(entries.map((e) => [e.id, e])),
  settings: DEFAULT_SETTINGS,
  lastUpdateCheck: 123,
  syncedUid: 'u1',
});

describe('saving the library', () => {
  it('does not save "hydrated", and saves the chapters read once (the log has them)', () => {
    const text = serializeState(state(entry()));
    const saved = JSON.parse(text);
    expect(saved.hydrated).toBeUndefined();
    expect(saved.entries.m1.readLog).toEqual({ 1: 10, 2: 11 });
    expect(saved.entries.m1.readChapters).toBeUndefined();
    expect(saved.lastUpdateCheck).toBe(123);
    expect(saved.syncedUid).toBe('u1');
  });

  it('an old entry with no log keeps its list', () => {
    const old = entry({ readLog: undefined, readChapters: ['7'] });
    expect(JSON.parse(serializeState(state(old))).entries.m1.readChapters).toEqual(['7']);
  });

  it('is smaller for a big library (the list of chapters is not written twice)', () => {
    const keys = Array.from({ length: 300 }, (_, i) => String(i + 1));
    const log = Object.fromEntries(keys.map((k, i) => [k, 1_700_000_000_000 + i]));
    const big = state(...Array.from({ length: 100 }, (_, i) => entry({ id: `m${i}`, readChapters: keys, readLog: log })));
    const before = JSON.stringify({ ...big, hydrated: undefined }).length;
    const after = serializeState(big).length;
    expect(after).toBeLessThan(before);
    expect(before - after).toBeGreaterThan(100 * 300 * 3); // at least the chapter list of every title
  });
});

describe('reading the library back', () => {
  it('rebuilds the list of chapters read from the log, so nothing is lost', () => {
    const result = parseStored(serializeState(state(entry({ readChapters: ['1', '2'], readLog: { 1: 10, 2: 11, 3: -12 } }))));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const back = result.payload.entries!.m1;
    expect([...back.readChapters].sort()).toEqual(['1', '2']); // chapter 3 was marked unread (negative time)
    expect(back.readLog).toEqual({ 1: 10, 2: 11, 3: -12 });
  });

  it('upgrades an old entry: its list becomes a log', () => {
    const revived = reviveEntry(entry({ readLog: undefined, readChapters: ['4', '5'], lastReadAt: 50 }));
    expect(Object.keys(revived.readLog!).sort()).toEqual(['4', '5']);
    expect([...revived.readChapters].sort()).toEqual(['4', '5']);
  });

  it('a new install (nothing saved) is fine', () => {
    expect(parseStored(null)).toEqual({ ok: true, payload: {} });
    expect(parseStored('')).toEqual({ ok: true, payload: {} });
  });

  it('reports a text that cannot be understood, instead of treating it as empty', () => {
    expect(parseStored('not json')).toEqual({ ok: false, reason: 'damaged' });
    expect(parseStored('[1,2]')).toEqual({ ok: false, reason: 'damaged' });
    expect(parseStored('5')).toEqual({ ok: false, reason: 'damaged' });
  });

  it('skips an entry that is not an object, keeps the rest', () => {
    const r = parseStored(JSON.stringify({ entries: { a: null, b: entry({ id: 'b' }) } }));
    expect(r.ok && Object.keys(r.payload.entries!)).toEqual(['b']);
  });
});

describe('the cloud form of an entry is worked out once per entry', () => {
  it('gives the same result object for the same entry', () => {
    const e = entry();
    expect(pendingOf(e)).toBe(pendingOf(e));
  });

  it('a changed entry (a new object) is worked out again', () => {
    const e = entry();
    const changed = { ...e, favorite: false, favoriteAt: 9 };
    expect(pendingOf(changed)).not.toBe(pendingOf(e));
    expect(pendingOf(changed).hash).not.toBe(pendingOf(e).hash);
  });

  it('entriesToUpload still finds what differs from the cloud', () => {
    const a = entry({ id: 'a' });
    const b = entry({ id: 'b' });
    const known = new Map([['a', pendingOf(a).hash]]);
    expect(entriesToUpload({ a, b }, known).map((p) => p.id)).toEqual(['b']);
    expect(entriesToUpload({ a, b }, known).map((p) => p.id)).toEqual(['b']); // asking again gives the same answer
  });
});
