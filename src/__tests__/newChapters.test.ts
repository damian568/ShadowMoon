import { DEFAULT_SETTINGS, reducer, type LibraryEntry, type State } from '../store/reducer';
import { entryFromSynced, toSynced } from '../sync/merge';
import { chaptersAfterLastRead } from '../utils/newChapters';

const KEYS = ['1', '2', '3', '4', '5'];

describe('chaptersAfterLastRead', () => {
  it('counts the chapters after the last one read', () => {
    expect(chaptersAfterLastRead(KEYS, ['1', '2', '3', '4'])).toBe(1);
    expect(chaptersAfterLastRead(KEYS, ['1', '2', '3'])).toBe(2);
    expect(chaptersAfterLastRead(KEYS, KEYS)).toBe(0);
  });
  it('is 0 when nothing is read, or nothing read is in the list', () => {
    expect(chaptersAfterLastRead(KEYS, [])).toBe(0);
    expect(chaptersAfterLastRead(KEYS, ['99'])).toBe(0);
    expect(chaptersAfterLastRead([], ['1'])).toBe(0);
  });
  it('uses the last read chapter even when an earlier one was skipped', () => {
    expect(chaptersAfterLastRead(KEYS, ['1', '3'])).toBe(2);
  });
});

/** A library that has just come back from the account after switching profile, with the chapter count it had saved. */
function fromAccount(over: Partial<LibraryEntry> & { savedCount?: number } = {}): LibraryEntry {
  const { savedCount = 0, ...rest } = over;
  const local: LibraryEntry = {
    id: 'm1',
    title: 'One',
    coverUrl: '',
    type: 'manhwa',
    favorite: true,
    status: 'completed',
    statusAt: 5,
    readChapters: ['1', '2', '3', '4'],
    totalChapters: savedCount,
    newChapters: 0,
    addedAt: 1,
    ...rest,
  };
  return entryFromSynced(toSynced(local));
}

const stateWith = (e: LibraryEntry): State => ({
  hydrated: true,
  entries: { [e.id]: e },
  settings: DEFAULT_SETTINGS,
  lastUpdateCheck: null,
  syncedUid: 'u1#p1',
});

describe('new chapters after switching profile', () => {
  it('a Done title with no saved count: the chapter after the last read one is new, and the title is Reading again', () => {
    const after = reducer(stateWith(fromAccount()), {
      type: 'applyUpdates',
      at: 1000,
      results: [{ id: 'm1', latestUploadedChapter: 'x', totalChapters: 5, chapterKeys: KEYS }],
    });
    const e = after.entries.m1;
    expect(e.newChapters).toBe(1);
    expect(e.status).toBe('reading');
    expect(e.statusAt).toBe(1000); // so the change is saved to the account
    expect(e.cloudFresh).toBeUndefined();
    expect(e.totalChapters).toBe(5);
  });

  it('a Done title that really has nothing new stays Done with no badge', () => {
    const after = reducer(stateWith(fromAccount()), {
      type: 'applyUpdates',
      at: 1000,
      results: [{ id: 'm1', latestUploadedChapter: 'x', totalChapters: 4, chapterKeys: KEYS.slice(0, 4) }],
    });
    expect(after.entries.m1.newChapters).toBe(0);
    expect(after.entries.m1.status).toBe('completed');
  });

  it('with a saved count, new chapters are told by comparing it, like on the first phone', () => {
    const e = fromAccount({ savedCount: 4 });
    expect(e.totalChapters).toBe(4);
    const after = reducer(stateWith(e), {
      type: 'applyUpdates',
      at: 1000,
      results: [{ id: 'm1', latestUploadedChapter: 'x', totalChapters: 6, chapterKeys: ['1', '2', '3', '4', '5', '6'] }],
    });
    expect(after.entries.m1.newChapters).toBe(2);
    expect(after.entries.m1.status).toBe('reading');
  });

  it('a title you are still reading is not flooded with "new" chapters just because it has unread ones', () => {
    const e = fromAccount({ status: 'reading', readChapters: ['1', '2'] });
    const after = reducer(stateWith(e), {
      type: 'applyUpdates',
      at: 1000,
      results: [{ id: 'm1', latestUploadedChapter: 'x', totalChapters: 5, chapterKeys: KEYS }],
    });
    expect(after.entries.m1.newChapters).toBe(0);
    expect(after.entries.m1.status).toBe('reading');
    expect(after.entries.m1.totalChapters).toBe(5); // from now on the count is the baseline
  });

  it('a title whose chapter list could not be fetched stays marked, so it is looked at again', () => {
    const after = reducer(stateWith(fromAccount()), {
      type: 'applyUpdates',
      at: 1000,
      results: [{ id: 'm1', latestUploadedChapter: null }],
    });
    expect(after.entries.m1.cloudFresh).toBe(true);
    expect(after.entries.m1.status).toBe('completed');
  });

  it('opening the title page also moves a Done title back to Reading when a chapter is new', () => {
    const e = fromAccount();
    const chapters = KEYS.map((k) => ({ id: `c${k}`, key: k, chapter: k, readableAt: '2026-01-01', pages: 1 })) as never;
    const after = reducer(stateWith(e), { type: 'syncChapters', manga: e, chapters });
    expect(after.entries.m1.status).toBe('reading');
    expect(after.entries.m1.cloudFresh).toBeUndefined();
  });

  it('switching to another profile makes the next update check due at once', () => {
    const s0: State = { ...stateWith(fromAccount()), syncedUid: 'u1', lastUpdateCheck: 12345 };
    const next = reducer(s0, { type: 'adoptAccount', uid: 'u1#p1' });
    expect(next.entries).toEqual({});
    expect(next.lastUpdateCheck).toBeNull();
    // First sign-in on a phone that was never synced keeps its check time.
    const first = reducer({ ...s0, syncedUid: null }, { type: 'adoptAccount', uid: 'u1' });
    expect(first.lastUpdateCheck).toBe(12345);
  });
});
