/**
 * A page picture that fails to load (a dropped connection, a busy image server) is tried again by itself a couple of
 * times before the "tap to retry" button appears, and a picture that neither loads nor fails (a stalled download) is
 * treated as failed after a while, instead of showing a spinner for ever.
 */

/** Wait before the 1st and the 2nd automatic retry. */
export const RETRY_DELAYS_MS = [1500, 3500] as const;
/** A picture that has not loaded after this long counts as failed. */
export const STALL_MS = 25_000;

/** How long to wait before the next automatic retry after `failures` failures in a row, or null when it is time to give up. */
export function retryDelay(failures: number): number | null {
  return failures >= 0 && failures < RETRY_DELAYS_MS.length ? RETRY_DELAYS_MS[failures] : null;
}
