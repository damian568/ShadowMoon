import { DEFAULT_SETTINGS, reducer, type Action, type MangaLite, type Settings, type State } from '../store/reducer';
import {
  SYNCED_SETTING_KEYS,
  mergeSettings,
  sanitizeRemoteSettings,
  settingsToUpload,
  stampChanged,
  type RemoteSettings,
  type SettingsTimes,
} from '../sync/settingsSync';

const settings = (over: Partial<Settings> = {}): Settings => ({ ...DEFAULT_SETTINGS, ...over });

describe('sanitizeRemoteSettings', () => {
  it('reads a valid document', () => {
    const doc = { values: { readerMode: 'paged', dataSaver: true, language: 'es' }, at: { readerMode: 10, dataSaver: 20, language: 30 } };
    expect(sanitizeRemoteSettings(doc)).toEqual(doc);
  });

  it('ignores settings with an invalid value or no valid change time, and anything it does not know', () => {
    const result = sanitizeRemoteSettings({
      values: { readerMode: 'sideways', dataSaver: 'yes', language: 'fr', novelFontSize: 18, unknown: 1, showMature: true, autoUpdateMinutes: 2.5 },
      at: { readerMode: 10, dataSaver: 10, language: 0, novelFontSize: 40, unknown: 5, showMature: 'now', autoUpdateMinutes: 9 },
    });
    expect(result).toEqual({ values: { novelFontSize: 18 }, at: { novelFontSize: 40 } });
  });

  it('is null for something that is not a settings document', () => {
    expect(sanitizeRemoteSettings(undefined)).toBeNull();
    expect(sanitizeRemoteSettings(null)).toBeNull();
    expect(sanitizeRemoteSettings('x')).toBeNull();
    expect(sanitizeRemoteSettings({ values: [], at: {} })).toBeNull();
    expect(sanitizeRemoteSettings({ values: {}, at: {} })).toBeNull();
  });

  it('keeps the font size inside a sane range', () => {
    expect(sanitizeRemoteSettings({ values: { novelFontSize: 500 }, at: { novelFontSize: 1 } })).toBeNull();
  });
});

describe('stampChanged', () => {
  it('stamps only the settings that really changed', () => {
    const before = settings({ settingsAt: { language: 5 } });
    const after = { ...before, readerMode: 'paged' as const, language: 'en' };
    expect(stampChanged(before, after, 100)).toEqual({ language: 5, readerMode: 100 });
  });

  it('leaves the times alone when nothing synced changed (also for the Dark/Light choice, which is synced separately)', () => {
    const before = settings();
    expect(stampChanged(before, { ...before, appearance: 'light' }, 100)).toBeUndefined();
  });
});

describe('mergeSettings', () => {
  const remote = (values: RemoteSettings['values'], at: SettingsTimes): RemoteSettings => ({ values, at });

  it('takes a setting the account changed more recently', () => {
    const local = settings({ readerMode: 'vertical', settingsAt: { readerMode: 10 } });
    const merged = mergeSettings(local, remote({ readerMode: 'paged' }, { readerMode: 20 }), DEFAULT_SETTINGS, 99);
    expect(merged.readerMode).toBe('paged');
    expect(merged.settingsAt?.readerMode).toBe(20);
  });

  it('keeps a setting changed here more recently than the account', () => {
    const local = settings({ readerMode: 'vertical', settingsAt: { readerMode: 30 } });
    const merged = mergeSettings(local, remote({ readerMode: 'paged' }, { readerMode: 20 }), DEFAULT_SETTINGS, 99);
    expect(merged.readerMode).toBe('vertical');
    expect(merged.settingsAt?.readerMode).toBe(30);
  });

  it('restores every setting on a phone that was reset to defaults', () => {
    const cloud = remote(
      { contentKind: 'novel', provider: 'mangaread', language: 'es', dataSaver: true, readerMode: 'paged', showMature: true, novelFontSize: 22, autoUpdateMinutes: 0, novelProvider: 'novelbin', saveSourceManga: false },
      Object.fromEntries(SYNCED_SETTING_KEYS.map((k) => [k, 50])),
    );
    const merged = mergeSettings(DEFAULT_SETTINGS, cloud, DEFAULT_SETTINGS, 99);
    for (const key of SYNCED_SETTING_KEYS) expect(merged[key]).toBe(cloud.values[key]);
  });

  it('marks a setting chosen before the account had any as changed now, so it gets uploaded', () => {
    const local = settings({ dataSaver: true }); // changed before ever signing in: no change time yet
    const merged = mergeSettings(local, null, DEFAULT_SETTINGS, 777);
    expect(merged.dataSaver).toBe(true);
    expect(merged.settingsAt).toEqual({ dataSaver: 777 });
  });

  it('does not upload plain defaults, so a freshly reset phone cannot overwrite an account', () => {
    const merged = mergeSettings(DEFAULT_SETTINGS, null, DEFAULT_SETTINGS, 777);
    expect(merged).toBe(DEFAULT_SETTINGS);
    expect(settingsToUpload(merged, {})).toBeNull();
  });

  it('returns the same object when nothing changes', () => {
    const local = settings({ readerMode: 'paged', settingsAt: { readerMode: 40 } });
    expect(mergeSettings(local, remote({ readerMode: 'paged' }, { readerMode: 40 }), DEFAULT_SETTINGS, 99)).toBe(local);
  });

  it('only touches the settings the account has: the rest stay as they are', () => {
    const local = settings({ language: 'fr', settingsAt: { language: 5 } });
    const merged = mergeSettings(local, remote({ dataSaver: true }, { dataSaver: 8 }), DEFAULT_SETTINGS, 99);
    expect(merged.language).toBe('fr');
    expect(merged.dataSaver).toBe(true);
    expect(merged.settingsAt).toEqual({ language: 5, dataSaver: 8 });
  });
});

describe('settingsToUpload', () => {
  it('lists only the settings the account does not have the latest change of', () => {
    const local = settings({ readerMode: 'paged', dataSaver: true, language: 'es', settingsAt: { readerMode: 30, dataSaver: 20, language: 10 } });
    expect(settingsToUpload(local, { readerMode: 30, dataSaver: 5 })).toEqual({
      values: { dataSaver: true, language: 'es' },
      at: { dataSaver: 20, language: 10 },
    });
  });

  it('is null when the account is up to date', () => {
    const local = settings({ readerMode: 'paged', settingsAt: { readerMode: 30 } });
    expect(settingsToUpload(local, { readerMode: 30 })).toBeNull();
    expect(settingsToUpload(settings(), {})).toBeNull();
  });
});

describe('settings follow the account through the store', () => {
  const manga: MangaLite = { id: 'm1', title: 'Manga One', coverUrl: '', type: 'manhwa' };
  const run = (state: State, ...actions: Action[]) => actions.reduce(reducer, state);
  const fresh = (): State => ({ hydrated: true, entries: {}, settings: DEFAULT_SETTINGS, lastUpdateCheck: null, syncedUid: null });

  it('stamps a change when a setting is changed, and not when it is set to the value it already has', () => {
    const changed = run(fresh(), { type: 'settings', patch: { readerMode: 'paged' } });
    expect(changed.settings.settingsAt?.readerMode).toBeGreaterThan(0);
    const same = run(changed, { type: 'settings', patch: { readerMode: 'paged' } });
    expect(same.settings.settingsAt).toEqual(changed.settings.settingsAt);
  });

  it('the settings made in one account are back after signing out and signing in again', () => {
    // Signed in: change settings. They are saved to the account (here: what would be uploaded).
    const phone = run(
      fresh(),
      { type: 'adoptAccount', uid: 'alice' },
      { type: 'settings', patch: { readerMode: 'paged', dataSaver: true, language: 'es', showMature: true, autoUpdateMinutes: 0 } },
    );
    const upload = settingsToUpload(phone.settings, {})!;
    const cloud: RemoteSettings = { values: upload.values, at: upload.at };

    // Sign out: the phone goes back to defaults.
    const signedOut = run(phone, { type: 'resetAll' });
    expect(signedOut.settings).toEqual(DEFAULT_SETTINGS);

    // Sign in again: the account's settings come back.
    const back = run(signedOut, { type: 'adoptAccount', uid: 'alice' }, { type: 'mergeSettings', remote: cloud, now: 1 });
    expect(back.settings).toMatchObject({ readerMode: 'paged', dataSaver: true, language: 'es', showMature: true, autoUpdateMinutes: 0 });
  });

  it('two phones changing different settings keep both changes', () => {
    const a = run(fresh(), { type: 'settings', patch: { readerMode: 'paged' } });
    const b = run(fresh(), { type: 'settings', patch: { dataSaver: true } });
    const cloudFromA = settingsToUpload(a.settings, {})!;
    const cloudFromB = settingsToUpload(b.settings, {})!;
    const cloud: RemoteSettings = {
      values: { ...cloudFromA.values, ...cloudFromB.values },
      at: { ...cloudFromA.at, ...cloudFromB.at },
    };
    const merged = run(a, { type: 'mergeSettings', remote: cloud, now: 1 });
    expect(merged.settings).toMatchObject({ readerMode: 'paged', dataSaver: true });
  });

  it('a language that arrives from the account is treated like a language change here (a clean re-sync of the library)', () => {
    const withTitle = run(fresh(), { type: 'toggleFavorite', manga }, { type: 'openChapter', manga, chapter: { id: 'c', key: '1', chapter: '1', volume: null, title: null, pages: 3, externalUrl: null, readableAt: '2026-01-01', group: null } });
    const cloud: RemoteSettings = { values: { language: 'fr' }, at: { language: 5 } };
    const merged = run({ ...withTitle, lastUpdateCheck: 123 }, { type: 'mergeSettings', remote: cloud, now: 9 });
    expect(merged.settings.language).toBe('fr');
    expect(merged.lastUpdateCheck).toBeNull();
    expect(Object.keys(merged.entries)).toEqual(['m1']); // the library itself is kept
  });

  it('another account on the same phone does not inherit the previous account\'s settings', () => {
    const alice = run(fresh(), { type: 'adoptAccount', uid: 'alice' }, { type: 'settings', patch: { dataSaver: true, readerMode: 'paged' } });
    const bob = run(alice, { type: 'adoptAccount', uid: 'bob' });
    expect(bob.settings.dataSaver).toBe(false);
    expect(bob.settings.readerMode).toBe('auto');
    expect(bob.settings.settingsAt).toBeUndefined();
  });

  it('a phone used before signing in keeps its settings and they become the account\'s', () => {
    const before = run(fresh(), { type: 'settings', patch: { dataSaver: true } }, { type: 'resetAll' }, { type: 'settings', patch: { dataSaver: true } });
    const signedIn = run({ ...before, settings: { ...before.settings, settingsAt: undefined } }, { type: 'adoptAccount', uid: 'alice' }, { type: 'mergeSettings', remote: null, now: 500 });
    expect(signedIn.settings.dataSaver).toBe(true);
    expect(settingsToUpload(signedIn.settings, {})).toEqual({ values: { dataSaver: true }, at: { dataSaver: 500 } });
  });
});
