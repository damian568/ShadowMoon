import { DEFAULT_SETTINGS, reducer, type State } from '../store/reducer';
import { switchProfileSafely, type SwitchProfileSteps } from '../sync/switchProfile';
import {
  AVATAR_COLORS,
  AVATAR_ICONS,
  MAIN_PROFILE_ID,
  MAX_PHOTO_CHARS,
  MAX_PROFILES,
  PHOTO_PREFIX,
  ProfileError,
  parseAvatar,
  parsePhoto,
  photoFromBase64,
  setProfileAvatar,
  setProfilePhoto,
  addProfile,
  avatarColor,
  canAddProfile,
  defaultProfiles,
  newProfileId,
  normalizeProfileName,
  parseProfiles,
  pickActiveProfile,
  profileBase,
  removeProfile,
  renameProfile,
  spaceKey,
  validateProfileName,
  type Profile,
} from '../utils/profiles';

const main = (name = 'Ana'): Profile => ({ id: MAIN_PROFILE_ID, name, createdAt: 0 });
const make = (n: number): Profile[] => [main(), ...Array.from({ length: n - 1 }, (_, i) => ({ id: `p${i}`, name: `Reader ${i}`, createdAt: i + 1 }))];

describe('profile names', () => {
  it('tidies spaces', () => expect(normalizeProfileName('  Ana   Maria ')).toBe('Ana Maria'));

  it('accepts an ordinary name', () => expect(validateProfileName('Ben', [main()])).toBeUndefined());

  it('rejects an empty, too long or control-character name', () => {
    expect(validateProfileName('   ', [])).toBeTruthy();
    expect(validateProfileName('x'.repeat(21), [])).toBeTruthy();
    expect(validateProfileName('x'.repeat(20), [])).toBeUndefined();
    expect(validateProfileName('a\u0007b', [])).toBeTruthy();
  });

  it('every profile is unique: a name already used (ignoring case and spaces) is rejected', () => {
    expect(validateProfileName('ana', [main('Ana')])).toMatch(/already/);
    expect(validateProfileName('  ANA ', [main('Ana')])).toMatch(/already/);
  });

  it('renaming a profile to its own name is fine, to another profile\'s name is not', () => {
    const list = [main('Ana'), { id: 'p1', name: 'Ben', createdAt: 1 }];
    expect(validateProfileName('Ben', list, 'p1')).toBeUndefined();
    expect(validateProfileName('Ana', list, 'p1')).toMatch(/already/);
  });
});

describe('the list of profiles', () => {
  it('an account holds up to 10 profiles', () => {
    expect(MAX_PROFILES).toBe(10);
    expect(canAddProfile(make(9))).toBe(true);
    expect(canAddProfile(make(10))).toBe(false);
  });

  it('adds a profile with the given id and time', () => {
    const next = addProfile([main()], ' Ben ', 'pX', 5);
    expect(next).toHaveLength(2);
    expect(next[1]).toEqual({ id: 'pX', name: 'Ben', createdAt: 5 });
  });

  it('refuses an 11th profile and a repeated name with a friendly error', () => {
    expect(() => addProfile(make(10), 'Extra', 'pZ', 1)).toThrow(ProfileError);
    expect(() => addProfile(make(10), 'Extra', 'pZ', 1)).toThrow(/up to 10/);
    expect(() => addProfile([main('Ana')], 'ana', 'pZ', 1)).toThrow(/already/);
  });

  it('renames only the chosen profile', () => {
    const list = [main('Ana'), { id: 'p1', name: 'Ben', createdAt: 1 }];
    expect(renameProfile(list, 'p1', 'Bo').map((p) => p.name)).toEqual(['Ana', 'Bo']);
    expect(() => renameProfile(list, 'gone', 'Bo')).toThrow(/no longer exists/);
  });

  it('deletes a profile, but never the first one', () => {
    const list = [main(), { id: 'p1', name: 'Ben', createdAt: 1 }];
    expect(removeProfile(list, 'p1')).toEqual([main()]);
    expect(() => removeProfile(list, MAIN_PROFILE_ID)).toThrow(/first profile/);
    expect(() => removeProfile(list, 'nope')).toThrow(/no longer exists/);
  });

  it('new ids are safe in a Firestore path and differ', () => {
    const a = newProfileId(1000, () => 0.1);
    const b = newProfileId(1000, () => 0.9);
    expect(a).toMatch(/^p[a-z0-9]+$/);
    expect(a).not.toBe(b);
    expect(a).not.toBe(MAIN_PROFILE_ID);
  });
});

describe('reading the saved list', () => {
  it('an account that never made a profile gets just the first one, named like the account', () => {
    expect(parseProfiles(undefined, 'Ana')).toEqual(defaultProfiles('Ana'));
    expect(parseProfiles({}, 'Ana')[0]).toMatchObject({ id: MAIN_PROFILE_ID, name: 'Ana' });
  });

  it('drops malformed items and duplicate ids, and keeps the first profile first', () => {
    const list = parseProfiles(
      {
        list: [
          { id: 'p1', name: 'Ben', createdAt: 2 },
          null,
          { id: 'p1', name: 'Again', createdAt: 3 },
          { id: 'bad/id', name: 'Slash', createdAt: 1 },
          { id: 'p2', name: '   ', createdAt: 1 },
          { id: MAIN_PROFILE_ID, name: 'Ana', createdAt: 0 },
        ],
      },
      'Zed',
    );
    expect(list.map((p) => p.id)).toEqual([MAIN_PROFILE_ID, 'p1']);
    expect(list[1].name).toBe('Ben');
  });

  it('adds the first profile when the saved list lacks it, and never exceeds 10', () => {
    const many = { list: Array.from({ length: 14 }, (_, i) => ({ id: `p${i}`, name: `R${i}`, createdAt: i })) };
    const list = parseProfiles(many, 'Ana');
    expect(list).toHaveLength(10);
    expect(list[0].id).toBe(MAIN_PROFILE_ID);
  });

  it('opens the remembered profile if it still exists, otherwise the first', () => {
    const list = [main(), { id: 'p1', name: 'Ben', createdAt: 1 }];
    expect(pickActiveProfile(list, 'p1')).toBe('p1');
    expect(pickActiveProfile(list, 'deleted')).toBe(MAIN_PROFILE_ID);
    expect(pickActiveProfile(list, undefined)).toBe(MAIN_PROFILE_ID);
  });
});

describe('where a profile is stored', () => {
  it('the first profile keeps the paths used before profiles existed, so nothing is lost', () => {
    expect(profileBase('u1', MAIN_PROFILE_ID)).toEqual(['users', 'u1']);
    expect(spaceKey('u1', MAIN_PROFILE_ID)).toBe('u1');
  });

  it('other profiles have their own area inside the account', () => {
    expect(profileBase('u1', 'p9')).toEqual(['users', 'u1', 'profiles', 'p9']);
    expect(spaceKey('u1', 'p9')).toBe('u1#p9');
  });

  it('different profiles get different keys and steady, different-looking colours', () => {
    expect(spaceKey('u1', 'p1')).not.toBe(spaceKey('u1', 'p2'));
    expect(avatarColor('p1')).toBe(avatarColor('p1'));
    const colours = new Set(['main', 'p1', 'p2', 'p3', 'p4', 'p5'].map(avatarColor));
    expect(colours.size).toBeGreaterThan(2);
  });
});

describe('profiles keep their libraries apart', () => {
  const fresh = (): State => ({ hydrated: true, entries: {}, settings: DEFAULT_SETTINGS, lastUpdateCheck: null, syncedUid: null });
  const manga = { id: 'm1', title: 'One', coverUrl: '', type: 'manga' as const };

  it('switching to another profile of the same account empties the phone, so libraries are never mixed', () => {
    let s = reducer(fresh(), { type: 'adoptAccount', uid: spaceKey('u1', MAIN_PROFILE_ID) });
    s = reducer(s, { type: 'toggleFavorite', manga });
    s = reducer(s, { type: 'settings', patch: { showMature: true } });
    expect(Object.keys(s.entries)).toEqual(['m1']);

    const other = reducer(s, { type: 'adoptAccount', uid: spaceKey('u1', 'p1') });
    expect(other.entries).toEqual({});
    expect(other.settings.showMature).toBe(false); // the other profile starts from the defaults
    expect(other.syncedUid).toBe('u1#p1');

    // Going back finds nothing locally either: the profile's library comes from the account.
    const back = reducer(other, { type: 'adoptAccount', uid: spaceKey('u1', MAIN_PROFILE_ID) });
    expect(back.entries).toEqual({});
    expect(back.syncedUid).toBe('u1');
  });

  it('an account saved before profiles existed is the first profile: nothing is reset on update', () => {
    const before: State = { ...fresh(), syncedUid: 'u1', entries: { m1: { id: 'm1', title: 'One', coverUrl: '', type: 'manga', favorite: true, status: null, readChapters: [], totalChapters: 0, newChapters: 0, addedAt: 1 } } };
    const after = reducer(before, { type: 'adoptAccount', uid: spaceKey('u1', MAIN_PROFILE_ID) });
    expect(after).toBe(before);
  });
});

describe('switchProfileSafely', () => {
  const steps = (over: Partial<SwitchProfileSteps> = {}) => {
    const calls: string[] = [];
    const s: SwitchProfileSteps = {
      flush: async () => {
        calls.push('flush');
        return true;
      },
      confirmLoss: async () => {
        calls.push('confirm');
        return false;
      },
      select: () => {
        calls.push('select');
      },
      ...over,
    };
    return { s, calls };
  };

  it('saves the open profile first, then switches', async () => {
    const { s, calls } = steps();
    await expect(switchProfileSafely(s)).resolves.toBe('switched');
    expect(calls).toEqual(['flush', 'select']);
  });

  it('when saving fails it asks, and stays put if the user says no', async () => {
    const { s, calls } = steps({ flush: async () => false });
    await expect(switchProfileSafely(s)).resolves.toBe('cancelled');
    expect(calls).toEqual(['confirm']);
  });

  it('switches anyway when the user accepts losing the unsaved changes', async () => {
    const { s, calls } = steps({ flush: async () => false, confirmLoss: async () => true });
    await expect(switchProfileSafely(s)).resolves.toBe('switched');
    expect(calls).toEqual(['select']);
  });

  it('a flush that throws counts as not saved', async () => {
    const { s, calls } = steps({
      flush: async () => {
        throw new Error('offline');
      },
    });
    await expect(switchProfileSafely(s)).resolves.toBe('cancelled');
    expect(calls).toEqual(['confirm']);
  });
});

describe('profile pictures (avatars)', () => {
  const rocket = { icon: 'rocket', color: AVATAR_COLORS[1] } as const;

  it('offers 30 distinct icons and 10 colours', () => {
    expect(AVATAR_ICONS).toHaveLength(30);
    expect(new Set(AVATAR_ICONS).size).toBe(30);
    expect(AVATAR_COLORS).toHaveLength(10);
  });

  it('accepts a known icon and colour and drops anything else', () => {
    expect(parseAvatar(rocket)).toEqual(rocket);
    expect(parseAvatar({ icon: 'rocket', color: '#123456' })).toBeUndefined();
    expect(parseAvatar({ icon: 'not-an-icon', color: AVATAR_COLORS[0] })).toBeUndefined();
    expect(parseAvatar(null)).toBeUndefined();
    expect(parseAvatar('rocket')).toBeUndefined();
  });

  it('a new profile can start with a picture, or without one', () => {
    expect(addProfile([main()], 'Ben', 'p1', 1, rocket)[1].avatar).toEqual(rocket);
    expect(addProfile([main()], 'Ben', 'p1', 1)[1]).not.toHaveProperty('avatar');
    expect(addProfile([main()], 'Ben', 'p1', 1, { icon: 'x', color: 'y' } as never)[1]).not.toHaveProperty('avatar');
  });

  it('sets, changes and clears the picture of one profile only', () => {
    const list = [main(), { id: 'p1', name: 'Ben', createdAt: 1 }];
    const set = setProfileAvatar(list, 'p1', rocket);
    expect(set[1].avatar).toEqual(rocket);
    expect(set[0]).not.toHaveProperty('avatar');
    const cleared = setProfileAvatar(set, 'p1', null);
    expect(cleared[1]).not.toHaveProperty('avatar');
    expect(() => setProfileAvatar(list, 'gone', rocket)).toThrow(/no longer exists/);
    expect(() => setProfileAvatar(list, 'p1', { icon: 'x', color: 'y' } as never)).toThrow(ProfileError);
  });

  it('the picture survives saving and reading the list, and a damaged one is ignored', () => {
    const saved = { list: [main(), { id: 'p1', name: 'Ben', createdAt: 1, avatar: rocket }, { id: 'p2', name: 'Cy', createdAt: 2, avatar: { icon: 9 } }] };
    const list = parseProfiles(saved, 'Ana');
    expect(list[1].avatar).toEqual(rocket);
    expect(list[2]).not.toHaveProperty('avatar');
  });
});

describe('profile photos', () => {
  const photo = `${PHOTO_PREFIX}/9j/4AAQSkZJRgABAQ==`;

  it('accepts a small JPEG data address and rejects everything else', () => {
    expect(parsePhoto(photo)).toBe(photo);
    expect(parsePhoto('data:image/png;base64,AAAA')).toBeUndefined();
    expect(parsePhoto('https://example.com/me.jpg')).toBeUndefined();
    expect(parsePhoto(`${PHOTO_PREFIX}`)).toBeUndefined();
    expect(parsePhoto(`${PHOTO_PREFIX}not base64 !!`)).toBeUndefined();
    expect(parsePhoto(null)).toBeUndefined();
    expect(parsePhoto(5)).toBeUndefined();
  });

  it('refuses a photo that is too big to keep in the account', () => {
    const big = `${PHOTO_PREFIX}${'A'.repeat(MAX_PHOTO_CHARS)}`;
    expect(parsePhoto(big)).toBeUndefined();
    expect(photoFromBase64('A'.repeat(MAX_PHOTO_CHARS))).toBeUndefined();
    expect(photoFromBase64('AAAA')).toBe(`${PHOTO_PREFIX}AAAA`);
    expect(photoFromBase64(undefined)).toBeUndefined();
  });

  it('a photo fits ten profiles inside one Firestore document (1 MB)', () => {
    expect(MAX_PHOTO_CHARS * MAX_PROFILES).toBeLessThan(900_000);
  });

  it('sets and removes the photo of one profile only', () => {
    const list = [main(), { id: 'p1', name: 'Ben', createdAt: 1 }];
    const set = setProfilePhoto(list, 'p1', photo);
    expect(set[1].photo).toBe(photo);
    expect(set[0]).not.toHaveProperty('photo');
    expect(setProfilePhoto(set, 'p1', null)[1]).not.toHaveProperty('photo');
    expect(() => setProfilePhoto(list, 'gone', photo)).toThrow(/no longer exists/);
    expect(() => setProfilePhoto(list, 'p1', 'nonsense')).toThrow(/too big/);
  });

  it('keeps the icon picture when the photo is removed', () => {
    const icon = { icon: 'rocket', color: AVATAR_COLORS[1] } as const;
    const list = setProfilePhoto(setProfileAvatar([main()], MAIN_PROFILE_ID, icon), MAIN_PROFILE_ID, photo);
    expect(list[0]).toMatchObject({ avatar: icon, photo });
    expect(setProfilePhoto(list, MAIN_PROFILE_ID, null)[0].avatar).toEqual(icon);
  });

  it('choosing an icon replaces the photo: a profile has one picture', () => {
    const icon = { icon: 'rocket', color: AVATAR_COLORS[1] } as const;
    const withPhoto = setProfilePhoto([main()], MAIN_PROFILE_ID, photo);
    const next = setProfileAvatar(withPhoto, MAIN_PROFILE_ID, icon);
    expect(next[0].avatar).toEqual(icon);
    expect(next[0]).not.toHaveProperty('photo');
    expect(setProfileAvatar(withPhoto, MAIN_PROFILE_ID, null)[0]).not.toHaveProperty('photo');
  });

  it('the photo survives saving and reading the list, and a damaged one is ignored', () => {
    const saved = { list: [main(), { id: 'p1', name: 'Ben', createdAt: 1, photo }, { id: 'p2', name: 'Cy', createdAt: 2, photo: 'data:text/html,<script>' }] };
    const list = parseProfiles(saved, 'Ana');
    expect(list[1].photo).toBe(photo);
    expect(list[2]).not.toHaveProperty('photo');
  });
});
