/**
 * Things the user is waiting for come before background work.
 *
 * Every website is asked politely, one request at a time with a gap (see src/providers/html.ts), so requests to one
 * site stand in a single line. The update check can put dozens of requests in that line; a chapter the user just opened
 * then waits behind all of them (measured: the page list of a chapter took 2.5 s instead of 0.6 s while an update
 * check was running). So screens mark what they load as "foreground", and the update check lets those go first: it waits
 * before each of its own requests while the user is loading something or reading, and carries on when it is quiet.
 */

/** How long after the user's last request the background work keeps waiting (the screen is probably about to ask more). */
export const QUIET_MS = 1500;
/** Background work never waits longer than this for a single request, so it cannot be held back forever. */
export const MAX_WAIT_MS = 20_000;
const POLL_MS = 250;

let inFlight = 0;
let lastAt = 0;

/** Something the user waits for is not counted as busy for longer than this, even if it never ends. */
export const FOREGROUND_MAX_MS = 90_000;

/** Run something the user is waiting for. */
export async function asForeground<T>(work: () => Promise<T>): Promise<T> {
  inFlight++;
  lastAt = Date.now();
  const start = Date.now();
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    inFlight--;
    lastAt = Date.now();
  };
  // Safety: a request that never ends must not keep the user "busy" (and the update check waiting) for ever.
  const safety = setTimeout(() => {
    if (Date.now() - start >= FOREGROUND_MAX_MS - 100) release();
  }, FOREGROUND_MAX_MS);
  try {
    return await work();
  } finally {
    clearTimeout(safety);
    release();
  }
}

/** Mark the user as busy until the returned function is called (for example while a chapter is open in the reader). */
export function holdForeground(): () => void {
  inFlight++;
  lastAt = Date.now();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    inFlight--;
    lastAt = Date.now();
  };
}

/** Whether something the user is waiting for is being loaded right now (used by the request line in html.ts). */
export const foregroundInFlight = (): boolean => inFlight > 0;

export const userIsBusy = (now: number = Date.now()): boolean => inFlight > 0 || now - lastAt < QUIET_MS;

/** Background work calls this before each request: it returns at once when the user is idle, otherwise after a pause. */
export async function waitUntilQuiet(maxWaitMs: number = MAX_WAIT_MS): Promise<void> {
  const start = Date.now();
  while (userIsBusy() && Date.now() - start < maxWaitMs) {
    await new Promise<void>((resolve) => setTimeout(resolve, POLL_MS));
  }
}

/** For tests: forget everything. */
export function _resetForeground() {
  inFlight = 0;
  lastAt = 0;
}
