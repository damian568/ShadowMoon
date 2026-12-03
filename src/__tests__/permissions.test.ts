import { accessLabel, accessState, type PermissionLike } from '../utils/permissions';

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

describe('words', () => {
  it('names the access and its state', () => {
    expect(accessLabel('camera', 'allowed')).toBe('Camera: allowed');
    expect(accessLabel('photos', 'limited')).toMatch(/only the photos you pick/);
    expect(accessLabel('camera', 'blocked')).toBe('Camera: not allowed');
    expect(accessLabel('photos', 'ask')).toMatch(/the phone asks the first time/);
  });
});
