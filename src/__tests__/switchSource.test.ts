import { DEFAULT_SETTINGS, reducer, type LibraryEntry, type State } from '../store/reducer';

const entry = (over: Partial<LibraryEntry> = {}): LibraryEntry => ({
  id: 'hentai20:wireless',
  title: 'Wireless Onahole',
  coverUrl: 'old.jpg',
  type: 'manhwa',
  favorite: true,
  favoriteAt: 5,
  status: 'reading',
  statusAt: 6,
  readChapters: ['1', '2', '3'],
  readLog: { 1: 10, 2: 11, 3: 12 },
  totalChapters: 40,
  newChapters: 2,
  syncedAt: 9,
  lastChapterId: 'old-chapter-id',
  lastChapterKey: '3',
  lastChapterLabel: 'Ch. 3',
  lastReadAt: 12,
  addedAt: 100,
  ...over,
});

const state = (...entries: LibraryEntry[]): State => ({
  hydrated: true,
  entries: Object.fromEntries(entries.map((e) => [e.id, e])),
  settings: DEFAULT_SETTINGS,
  lastUpdateCheck: null,
  syncedUid: 'u1',
});

const target = { id: 'manhwa18:wireless-onahole', title: 'Wireless Onahole', coverUrl: 'new.jpg', type: 'manhwa' as const, pubStatus: 'ongoing' };

describe('switchSource', () => {
  it('moves the title to the new source with everything you did', () => {
    const next = reducer(state(entry()), { type: 'switchSource', from: 'hentai20:wireless', to: target, now: 1000 });
    const moved = next.entries['manhwa18:wireless-onahole'];
    expect(moved).toMatchObject({
      favorite: true,
      status: 'reading',
      readChapters: expect.arrayContaining(['1', '2', '3']),
      lastChapterKey: '3',
      lastChapterLabel: 'Ch. 3',
      lastReadAt: 12,
      addedAt: 100,
      coverUrl: 'new.jpg',
    });
    expect(moved.readChapters).toHaveLength(3);
    expect(moved.readLog).toEqual({ 1: 10, 2: 11, 3: 12 }); // the same chapters, with the times you read them
  });

  it('starts the new source with no chapter count and marks it to be compared with the source', () => {
    const moved = reducer(state(entry()), { type: 'switchSource', from: 'hentai20:wireless', to: target, now: 1000 }).entries[target.id];
    expect(moved.totalChapters).toBe(0);
    expect(moved.syncedAt).toBeUndefined();
    expect(moved.cloudFresh).toBe(true);
    expect(moved.newChapters).toBe(0);
    expect(moved.lastChapterId).toBeUndefined(); // chapter ids belong to the old source
  });

  it('takes the title out of the library on the old source', () => {
    const next = reducer(state(entry()), { type: 'switchSource', from: 'hentai20:wireless', to: target, now: 1000 });
    const old = next.entries['hentai20:wireless'];
    expect(old.favorite).toBe(false);
    expect(old.status).toBeNull();
    expect(old.favoriteAt).toBe(1000); // so the removal reaches the account
    expect(old.statusAt).toBe(1000);
  });

  it('combines the two when the title is already in the library on the new source', () => {
    const there = entry({
      id: target.id,
      favorite: false,
      favoriteAt: 1,
      status: 'later',
      readChapters: ['3', '4'],
      readLog: { 3: 50, 4: 51 },
      lastChapterKey: '4',
      lastChapterLabel: 'Ch. 4',
      lastReadAt: 51,
      lastChapterId: 'new-chapter-id',
      totalChapters: 45,
      syncedAt: 20,
      addedAt: 200,
    });
    const next = reducer(state(entry(), there), { type: 'switchSource', from: 'hentai20:wireless', to: target, now: 1000 });
    const merged = next.entries[target.id];
    expect([...merged.readChapters].sort()).toEqual(['1', '2', '3', '4']);
    expect(merged.readLog?.['3']).toBe(50); // the newer reading of chapter 3 wins
    expect(merged.favorite).toBe(true);
    expect(merged.status).toBe('later'); // the one already there is kept
    expect(merged.lastChapterKey).toBe('4'); // where you read last
    expect(merged.lastChapterId).toBe('new-chapter-id');
    expect(merged.totalChapters).toBe(45); // its own chapter count is kept
    expect(merged.addedAt).toBe(100);
  });

  it('keeps a title with no status or favourite as it was', () => {
    const plain = entry({ favorite: false, status: null, readChapters: [], readLog: {} });
    const moved = reducer(state(plain), { type: 'switchSource', from: plain.id, to: target, now: 1000 }).entries[target.id];
    expect(moved.favorite).toBe(false);
    expect(moved.status).toBeNull();
  });

  it('does nothing for a title that is not in the library, or a move to itself', () => {
    const s = state(entry());
    expect(reducer(s, { type: 'switchSource', from: 'nope', to: target, now: 1 })).toBe(s);
    expect(reducer(s, { type: 'switchSource', from: 'hentai20:wireless', to: { ...target, id: 'hentai20:wireless' }, now: 1 })).toBe(s);
  });

  it('a Done title that has chapters after the last one read is Reading again once compared with its new source', () => {
    const done = entry({ status: 'completed', readChapters: ['1', '2', '3'], readLog: { 1: 10, 2: 11, 3: 12 } });
    const moved = reducer(state(done), { type: 'switchSource', from: done.id, to: target, now: 1000 });
    const after = reducer(moved, {
      type: 'applyUpdates',
      at: 2000,
      results: [{ id: target.id, latestUploadedChapter: 'x', totalChapters: 4, chapterKeys: ['1', '2', '3', '4'] }],
    });
    expect(after.entries[target.id].status).toBe('reading');
    expect(after.entries[target.id].newChapters).toBe(1);
  });
});
