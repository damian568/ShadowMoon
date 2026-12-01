import {
  PREVIEW_TIMING,
  PREVIEW_TOTAL_MS,
  clampPercent,
  describeLaunch,
  describeUpdate,
  previewSnapshot,
  updateErrorMessage,
  type UpdateSnapshot,
} from '../utils/appUpdate';

const idle: UpdateSnapshot = {
  enabled: true,
  checking: false,
  downloading: false,
  available: false,
  pending: false,
  restarting: false,
  checked: false,
};
const state = (over: Partial<UpdateSnapshot>): UpdateSnapshot => ({ ...idle, ...over });

describe('clampPercent', () => {
  it('turns 0-1 into a whole percentage', () => {
    expect(clampPercent(0)).toBe(0);
    expect(clampPercent(0.456)).toBe(46);
    expect(clampPercent(1)).toBe(100);
  });

  it('keeps out-of-range values inside 0-100', () => {
    expect(clampPercent(-0.5)).toBe(0);
    expect(clampPercent(3)).toBe(100);
  });

  it('is null when the size is not known (so the bar says "Starting…")', () => {
    expect(clampPercent(undefined)).toBeNull();
    expect(clampPercent(null)).toBeNull();
    expect(clampPercent(NaN)).toBeNull();
  });
});

describe('describeUpdate', () => {
  it('explains that updates are not available where the app cannot update itself', () => {
    const v = describeUpdate(state({ enabled: false, downloading: true, progress: 0.5 }));
    expect(v).toMatchObject({ phase: 'disabled', showBar: false, percent: null });
    expect(v.detail).toMatch(/Expo Go/);
  });

  it('shows the download progress as a percentage with a bar', () => {
    expect(describeUpdate(state({ downloading: true, progress: 0.42 }))).toMatchObject({
      phase: 'downloading',
      percent: 42,
      showBar: true,
      title: 'Downloading update',
    });
  });

  it('shows a starting state while the download size is not known yet', () => {
    const v = describeUpdate(state({ downloading: true }));
    expect(v).toMatchObject({ phase: 'downloading', percent: null, showBar: true });
    expect(v.detail).toMatch(/Starting/);
  });

  it('is ready to restart once the update is downloaded, at 100%', () => {
    expect(describeUpdate(state({ pending: true }))).toMatchObject({ phase: 'ready', percent: 100, showBar: true });
  });

  it('shows the update as still downloading even if it is also marked ready (restart not yet pressed)', () => {
    expect(describeUpdate(state({ downloading: true, progress: 0.9, pending: true })).phase).toBe('downloading');
  });

  it('shows restarting at 100%, ahead of everything else', () => {
    expect(describeUpdate(state({ restarting: true, pending: true, downloading: true }))).toMatchObject({ phase: 'restarting', percent: 100 });
  });

  it('reports an error with its message and no bar', () => {
    expect(describeUpdate(state({ error: 'Could not reach the update server.' }))).toMatchObject({
      phase: 'error',
      showBar: false,
      detail: 'Could not reach the update server.',
    });
  });

  it('checking, found and up to date', () => {
    expect(describeUpdate(state({ checking: true })).phase).toBe('checking');
    expect(describeUpdate(state({ available: true }))).toMatchObject({ phase: 'available', percent: 0, showBar: true });
    expect(describeUpdate(state({ checked: true })).phase).toBe('upToDate');
    expect(describeUpdate(idle).phase).toBe('idle');
  });
});

describe('describeLaunch (the screen shown before the app opens)', () => {
  it('says "Checking for updates…" from the first frame, before the library has reported anything', () => {
    expect(describeLaunch(idle)).toMatchObject({ phase: 'checking', title: 'Checking for updates…', showBar: false });
    expect(describeLaunch(state({ checking: true })).phase).toBe('checking');
  });

  it('keeps saying it while the check ends with "up to date", until the app opens', () => {
    expect(describeLaunch(state({ checked: true })).phase).toBe('checking');
  });

  it('shows the download with its progress bar as soon as one starts', () => {
    expect(describeLaunch(state({ downloading: true, progress: 0.3 }))).toMatchObject({ phase: 'downloading', percent: 30, showBar: true });
    expect(describeLaunch(state({ available: true }))).toMatchObject({ phase: 'available', showBar: true });
  });

  it('shows ready, restarting and errors as they are', () => {
    expect(describeLaunch(state({ pending: true })).phase).toBe('ready');
    expect(describeLaunch(state({ restarting: true })).phase).toBe('restarting');
    expect(describeLaunch(state({ error: 'No connection.' })).phase).toBe('error');
  });
});

describe('updateErrorMessage', () => {
  it('is null when there is no error', () => {
    expect(updateErrorMessage(null)).toBeNull();
    expect(updateErrorMessage(undefined)).toBeNull();
  });

  it('gives a connection hint for network problems and a general message otherwise', () => {
    expect(updateErrorMessage(new Error('Network request failed'))).toMatch(/internet connection/);
    expect(updateErrorMessage(new Error('Failed to download update'))).toMatch(/internet connection/);
    expect(updateErrorMessage(new Error('boom'))).toMatch(/Something went wrong/);
  });
});

describe('the update screen preview (Expo Go)', () => {
  const T = PREVIEW_TIMING;

  it('walks through checking, found, downloading and ready, then ends', () => {
    expect(describeLaunch(previewSnapshot(0)!).phase).toBe('checking');
    expect(describeLaunch(previewSnapshot(T.check + 1)!).phase).toBe('available');
    expect(describeLaunch(previewSnapshot(T.check + T.found + 1)!).phase).toBe('downloading');
    expect(describeLaunch(previewSnapshot(T.check + T.found + T.download + 1)!).phase).toBe('ready');
    expect(previewSnapshot(PREVIEW_TOTAL_MS)).toBeNull();
    expect(previewSnapshot(PREVIEW_TOTAL_MS + 5000)).toBeNull();
  });

  it('the progress bar fills smoothly from 0 to 100 percent while downloading', () => {
    const start = T.check + T.found;
    const percents = [0, 0.25, 0.5, 0.75, 0.999].map((f) => describeLaunch(previewSnapshot(start + f * T.download)!).percent as number);
    expect(percents[0]).toBe(0);
    expect(percents[4]).toBeGreaterThanOrEqual(99);
    for (let i = 1; i < percents.length; i++) expect(percents[i]).toBeGreaterThan(percents[i - 1]);
  });

  it('is short enough not to hold the app back for long', () => {
    expect(PREVIEW_TOTAL_MS).toBeLessThanOrEqual(7000);
  });
});
