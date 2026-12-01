import app from '../../app.json';
import pkg from '../../package.json';

const SEMVER = /^\d+\.\d+\.\d+$/;

describe('app versions', () => {
  it('the app version in app.json and package.json agree and look like 1.2.3', () => {
    expect(app.expo.version).toMatch(SEMVER);
    expect(pkg.version).toBe(app.expo.version);
  });

  it('the runtimeVersion is a fixed text, so raising the visible version does not cut installed apps off from updates', () => {
    // With `{ policy: 'appVersion' }` every version bump would change the runtime and installed apps would stop
    // receiving updates until a new APK is built. It is raised by hand only when a new APK is built.
    expect(typeof app.expo.runtimeVersion).toBe('string');
    expect(app.expo.runtimeVersion).toMatch(SEMVER);
  });

  it('the visible version is never behind the runtime version', () => {
    const [vMajor, vMinor] = app.expo.version.split('.').map(Number);
    const [rMajor, rMinor] = String(app.expo.runtimeVersion).split('.').map(Number);
    expect(vMajor * 1000 + vMinor).toBeGreaterThanOrEqual(rMajor * 1000 + rMinor);
  });
});
