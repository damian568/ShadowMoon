import AsyncStorage from '@react-native-async-storage/async-storage';

import { clearConsents, grantConsent, readConsent } from '../store/photoConsent';
import { accessLabel, accessReason, accessState, profileAccessState, type PermissionLike } from '../utils/permissions';
import { spaceKey } from '../utils/profiles';

// eslint-disable-next-line @typescript-eslint/no-require-imports
jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));

const p = (over: Partial<PermissionLike>): PermissionLike => ({ granted: false, canAskAgain: true, status: 'undetermined', ...over });

describe('accessState', () => {
  it('is unknown until the phone has answered', () => {
    expect(accessState(null)).toBeNull();
    expect(accessState(undefined)).toBeNull();
  });
  it('allowed when granted, limited when only picked photos are shared', () => {
    expect(accessState(p({ granted: true, status: 'granted' }))).toBe('allowed');
    expect(accessState(p({ granted: true, status: 'granted', accessPrivileges: 'all' }))).toBe('allowed');
    expect(accessState(p({ granted: true, status: 'granted', accessPrivileges: 'limited' }))).toBe('limited');
  });
  it('ask when never asked, blocked when refused', () => {
    expect(accessState(p({ status: 'undetermined' }))).toBe('ask');
    expect(accessState(p({ status: 'denied', canAskAgain: false }))).toBe('blocked');
    expect(accessState(p({ status: 'denied', canAskAgain: true }))).toBe('blocked');
  });
});

describe('every profile is asked for itself', () => {
  it('a profile that has not agreed is asked first, even if the phone already allows the app', () => {
    expect(profileAccessState('allowed', false)).toBe('ask');
    expect(profileAccessState('limited', false)).toBe('ask');
    expect(profileAccessState('ask', false)).toBe('ask');
  });
  it('a profile that agreed shows what the phone allows', () => {
    expect(profileAccessState('allowed', true)).toBe('allowed');
    expect(profileAccessState('limited', true)).toBe('limited');
    expect(profileAccessState('ask', true)).toBe('ask');
  });
  it('blocked in the phone stays blocked for every profile; unknown stays unknown', () => {
    expect(profileAccessState('blocked', true)).toBe('blocked');
    expect(profileAccessState('blocked', false)).toBe('blocked');
    expect(profileAccessState(null, true)).toBeNull();
  });
});

describe('words', () => {
  it('names the access and its state', () => {
    expect(accessLabel('camera', 'allowed')).toBe('Camera: allowed');
    expect(accessLabel('photos', 'limited')).toMatch(/only the photos you pick/);
    expect(accessLabel('camera', 'blocked')).toBe('Camera: not allowed');
    expect(accessLabel('photos', 'ask')).toMatch(/this profile asks first/);
  });
  it('names the profile and says what the access is used for', () => {
    const camera = accessReason('camera', 'Ben');
    expect(camera.title).toContain('Ben');
    expect(camera.message).toMatch(/only to take the profile picture/);
    expect(camera.message).toMatch(/not added to your phone/);
    const photos = accessReason('photos', 'Ben');
    expect(photos.title).toContain('Ben');
    expect(photos.message).toMatch(/only so you can choose one/);
    expect(photos.message).toMatch(/asked for itself/);
  });
});

describe('what each profile agreed to (on this phone)', () => {
  const ana = spaceKey('u1', 'main');
  const ben = spaceKey('u1', 'p1');
  beforeEach(async () => {
    await AsyncStorage.clear();
  });

  it('starts with nothing agreed', async () => {
    expect(await readConsent(ana)).toEqual({ camera: false, photos: false });
  });

  it('one profile agreeing does not make another profile agree', async () => {
    await grantConsent(ana, 'camera');
    expect(await readConsent(ana)).toEqual({ camera: true, photos: false });
    expect(await readConsent(ben)).toEqual({ camera: false, photos: false });
    await grantConsent(ben, 'photos');
    expect(await readConsent(ben)).toEqual({ camera: false, photos: true });
    expect(await readConsent(ana)).toEqual({ camera: true, photos: false });
  });

  it('keeps earlier answers when another one is added', async () => {
    await grantConsent(ana, 'camera');
    await grantConsent(ana, 'photos');
    expect(await readConsent(ana)).toEqual({ camera: true, photos: true });
  });

  it('signing out forgets every answer', async () => {
    await grantConsent(ana, 'camera');
    await clearConsents();
    expect(await readConsent(ana)).toEqual({ camera: false, photos: false });
  });

  it('ignores damaged saved data', async () => {
    await AsyncStorage.setItem('shadowmoon:photo-consent:v1', '{"u1":"yes","u2":{"camera":"true"}}');
    expect(await readConsent('u1')).toEqual({ camera: false, photos: false });
    expect(await readConsent('u2')).toEqual({ camera: false, photos: false });
    await AsyncStorage.setItem('shadowmoon:photo-consent:v1', 'not json');
    expect(await readConsent('u1')).toEqual({ camera: false, photos: false });
  });
});
