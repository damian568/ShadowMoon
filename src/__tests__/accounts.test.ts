import {
  MAX_SAVED_ACCOUNTS,
  accountLabel,
  canSwitch,
  otherAccounts,
  parseSavedAccounts,
  removeAccount,
  upsertAccount,
  type SavedAccount,
} from '../utils/accounts';

const acct = (uid: string, over: Partial<SavedAccount> = {}): SavedAccount => ({
  uid,
  email: `${uid}@example.com`,
  displayName: null,
  lastUsedAt: 1,
  ...over,
});

describe('upsertAccount', () => {
  it('adds a new account at the front', () => {
    const list = upsertAccount([acct('a', { lastUsedAt: 1 })], { uid: 'b', email: 'b@example.com', displayName: 'Bee' }, 50);
    expect(list.map((a) => a.uid)).toEqual(['b', 'a']);
    expect(list[0]).toEqual({ uid: 'b', email: 'b@example.com', displayName: 'Bee', lastUsedAt: 50 });
  });

  it('refreshes an account that is already saved instead of duplicating it, and moves it to the front', () => {
    const start = [acct('a'), acct('b')];
    const list = upsertAccount(start, { uid: 'b', email: 'new@example.com', displayName: 'New name' }, 99);
    expect(list.map((a) => a.uid)).toEqual(['b', 'a']);
    expect(list[0]).toMatchObject({ email: 'new@example.com', displayName: 'New name', lastUsedAt: 99 });
  });

  it('ignores an account with no email or no uid (it could not be signed back in)', () => {
    const start = [acct('a')];
    expect(upsertAccount(start, { uid: 'b', email: null, displayName: null }, 1)).toEqual(start);
    expect(upsertAccount(start, { uid: '', email: 'x@y.z', displayName: null }, 1)).toEqual(start);
  });

  it('keeps at most the newest few accounts', () => {
    let list: SavedAccount[] = [];
    for (let i = 0; i < MAX_SAVED_ACCOUNTS + 3; i++) list = upsertAccount(list, { uid: `u${i}`, email: `u${i}@x.co`, displayName: null }, i);
    expect(list).toHaveLength(MAX_SAVED_ACCOUNTS);
    expect(list[0].uid).toBe(`u${MAX_SAVED_ACCOUNTS + 2}`);
    expect(list.some((a) => a.uid === 'u0')).toBe(false);
  });

  it('does not change the list it was given', () => {
    const start = Object.freeze([acct('a')]);
    expect(() => upsertAccount(start, { uid: 'b', email: 'b@x.co', displayName: null }, 5)).not.toThrow();
    expect(start).toHaveLength(1);
  });
});

describe('removeAccount and otherAccounts', () => {
  const list = [acct('a'), acct('b'), acct('c')];

  it('removes one account by uid', () => {
    expect(removeAccount(list, 'b').map((a) => a.uid)).toEqual(['a', 'c']);
    expect(removeAccount(list, 'zzz')).toHaveLength(3);
  });

  it('lists the accounts other than the signed-in one', () => {
    expect(otherAccounts(list, 'b').map((a) => a.uid)).toEqual(['a', 'c']);
    expect(otherAccounts(list, null)).toHaveLength(3);
  });
});

describe('canSwitch', () => {
  it('is false with no account or only one saved account', () => {
    expect(canSwitch([])).toBe(false);
    expect(canSwitch([acct('a')])).toBe(false);
  });

  it('is true once more than one account is saved on the phone', () => {
    expect(canSwitch([acct('a'), acct('b')])).toBe(true);
  });

  it('does not count the same account twice', () => {
    expect(canSwitch([acct('a'), acct('a', { email: 'other@x.co' })])).toBe(false);
  });
});

describe('accountLabel', () => {
  it('prefers the nickname, then the start of the email', () => {
    expect(accountLabel({ displayName: 'Damian', email: 'd@x.co' })).toBe('Damian');
    expect(accountLabel({ displayName: null, email: 'sam.reader@x.co' })).toBe('sam.reader');
  });
});

describe('parseSavedAccounts', () => {
  it('reads back what was saved, newest first', () => {
    const raw = JSON.stringify([acct('a', { lastUsedAt: 5 }), acct('b', { lastUsedAt: 9 })]);
    expect(parseSavedAccounts(raw).map((a) => a.uid)).toEqual(['b', 'a']);
  });

  it('returns an empty list for nothing, broken text or the wrong shape', () => {
    expect(parseSavedAccounts(null)).toEqual([]);
    expect(parseSavedAccounts('')).toEqual([]);
    expect(parseSavedAccounts('{not json')).toEqual([]);
    expect(parseSavedAccounts('{"uid":"a"}')).toEqual([]);
  });

  it('drops invalid entries and repeated accounts, and fills in missing details', () => {
    const raw = JSON.stringify([
      null,
      'text',
      { uid: 'a' },
      { email: 'no-uid@x.co' },
      { uid: 'b', email: 'b@x.co' },
      { uid: 'b', email: 'dup@x.co', lastUsedAt: 50 },
      { uid: 'c', email: 'c@x.co', displayName: 7, lastUsedAt: 'soon' },
    ]);
    const list = parseSavedAccounts(raw);
    expect(list.map((a) => a.uid).sort()).toEqual(['b', 'c']);
    expect(list.find((a) => a.uid === 'b')).toMatchObject({ email: 'b@x.co', displayName: null, lastUsedAt: 0 });
    expect(list.find((a) => a.uid === 'c')).toMatchObject({ displayName: null, lastUsedAt: 0 });
  });

  it('never keeps a password, whatever is in storage', () => {
    const raw = JSON.stringify([{ uid: 'a', email: 'a@x.co', password: 'secret' }]);
    expect(Object.keys(parseSavedAccounts(raw)[0]).sort()).toEqual(['displayName', 'email', 'lastUsedAt', 'uid']);
  });
});
