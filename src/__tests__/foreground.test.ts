import { FOREGROUND_MAX_MS, MAX_WAIT_MS, QUIET_MS, _resetForeground, asForeground, holdForeground, userIsBusy, waitUntilQuiet } from '../utils/foreground';

beforeEach(() => {
  _resetForeground();
  jest.useFakeTimers().setSystemTime(new Date('2026-12-07T12:00:00.000Z'));
});
afterEach(() => jest.useRealTimers());

describe('userIsBusy', () => {
  it('is false when nothing has happened', () => {
    expect(userIsBusy()).toBe(false);
  });

  it('is true while something the user waits for is running, and for a moment after', async () => {
    let finish!: () => void;
    const work = asForeground(() => new Promise<string>((resolve) => (finish = () => resolve('done'))));
    expect(userIsBusy()).toBe(true);
    finish();
    await expect(work).resolves.toBe('done');
    expect(userIsBusy()).toBe(true); // the screen is probably about to ask for more
    jest.advanceTimersByTime(QUIET_MS - 1);
    expect(userIsBusy()).toBe(true);
    jest.advanceTimersByTime(2);
    expect(userIsBusy()).toBe(false);
  });

  it('a failing request also ends being busy, and the error still reaches the caller', async () => {
    await expect(asForeground(async () => Promise.reject(new Error('boom')))).rejects.toThrow('boom');
    jest.advanceTimersByTime(QUIET_MS + 1);
    expect(userIsBusy()).toBe(false);
  });

  it('is busy for as long as the reader is held, and releasing twice does no harm', () => {
    const release = holdForeground();
    jest.advanceTimersByTime(60_000);
    expect(userIsBusy()).toBe(true);
    release();
    release();
    jest.advanceTimersByTime(QUIET_MS + 1);
    expect(userIsBusy()).toBe(false);
  });
});

describe('waitUntilQuiet (what background work calls before each request)', () => {
  it('returns at once when the user is idle', async () => {
    await expect(waitUntilQuiet()).resolves.toBeUndefined();
  });

  it('waits while the user is busy, and carries on when it is quiet', async () => {
    const release = holdForeground();
    let resumed = false;
    const waiting = waitUntilQuiet().then(() => (resumed = true));
    await jest.advanceTimersByTimeAsync(5000);
    expect(resumed).toBe(false);
    release();
    await jest.advanceTimersByTimeAsync(QUIET_MS + 500);
    await waiting;
    expect(resumed).toBe(true);
  });

  it('never waits longer than the limit, even if the user stays busy', async () => {
    holdForeground(); // the reader stays open
    let resumed = false;
    const waiting = waitUntilQuiet().then(() => (resumed = true));
    await jest.advanceTimersByTimeAsync(MAX_WAIT_MS + 500);
    await waiting;
    expect(resumed).toBe(true);
  });

  it('a shorter limit can be given', async () => {
    holdForeground();
    let resumed = false;
    const waiting = waitUntilQuiet(1000).then(() => (resumed = true));
    await jest.advanceTimersByTimeAsync(1300);
    await waiting;
    expect(resumed).toBe(true);
  });
});

describe('a request that never ends', () => {
  it('stops counting as busy after 90 seconds, so the update check and the request line are not held for ever', async () => {
    void asForeground(() => new Promise<void>(() => {})); // never settles
    expect(userIsBusy()).toBe(true);
    jest.advanceTimersByTime(FOREGROUND_MAX_MS - 1000);
    expect(userIsBusy()).toBe(true);
    jest.advanceTimersByTime(2000);
    jest.advanceTimersByTime(QUIET_MS + 100);
    expect(userIsBusy()).toBe(false);
  });

  it('releasing twice (the safety timer, then the request ending) counts only once', async () => {
    let finish!: () => void;
    const work = asForeground(() => new Promise<void>((resolve) => (finish = resolve)));
    jest.advanceTimersByTime(FOREGROUND_MAX_MS + 100);
    void asForeground(() => new Promise<void>(() => {})); // another request starts and stays open
    finish();
    await work;
    expect(userIsBusy()).toBe(true); // the second one is still counted: nothing was released twice
  });
});
