/**
 * A network request that never answers must end with an error, not hang for ever.
 *
 * On Android the phone's network layer has no time limit by default, so a stalled connection leaves `fetch` waiting
 * with no end. The screen then shows "Loading…" until the app is restarted (and anything that remembers the waiting
 * request keeps handing it out). Requests are therefore given a deadline and cancelled when it passes.
 */
export class TimeoutError extends Error {
  constructor(message = 'The request took too long.') {
    super(message);
    this.name = 'TimeoutError';
  }
}

/** How long a website or API gets to answer before the request is given up. */
export const REQUEST_TIMEOUT_MS = 30_000;

/**
 * Run `run` and cancel it (through the AbortSignal it is given) when `ms` has passed. Rejects with a TimeoutError then.
 * The timer only cancels when the time has really passed, so a mocked timer that fires at once changes nothing.
 */
export async function withDeadline<T>(ms: number, run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  const start = Date.now();
  const timer = setTimeout(() => {
    if (Date.now() - start >= ms - 100) controller.abort();
  }, ms);
  try {
    return await run(controller.signal);
  } catch (e) {
    if (controller.signal.aborted) throw new TimeoutError();
    throw e;
  } finally {
    clearTimeout(timer);
  }
}
