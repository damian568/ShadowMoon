import { getHtmlText } from '../providers/html';
import { REQUEST_TIMEOUT_MS, TimeoutError, withDeadline } from '../utils/net';
import { RETRY_DELAYS_MS, STALL_MS, retryDelay } from '../utils/imageRetry';
import { instantTimers, mockFetch } from './helpers';

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

/** A request that never answers, but ends (like the real one) when it is cancelled. */
function hangingFetch() {
  const fn = jest.fn(
    (_url: string, init?: { signal?: AbortSignal }) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
      }),
  );
  globalThis.fetch = fn as unknown as typeof fetch;
  return fn;
}

describe('withDeadline', () => {
  it('passes the result through when the request answers in time', async () => {
    await expect(withDeadline(1000, async () => 'ok')).resolves.toBe('ok');
  });

  it('passes an ordinary error through', async () => {
    await expect(withDeadline(1000, async () => Promise.reject(new Error('boom')))).rejects.toThrow('boom');
  });

  it('cancels a request that never answers and rejects with a TimeoutError', async () => {
    jest.useFakeTimers();
    let signal: AbortSignal | undefined;
    const result = withDeadline(5000, (s) => {
      signal = s;
      return new Promise<string>((_resolve, reject) => s.addEventListener('abort', () => reject(new Error('aborted'))));
    });
    const check = expect(result).rejects.toBeInstanceOf(TimeoutError);
    await jest.advanceTimersByTimeAsync(5100);
    await check;
    expect(signal?.aborted).toBe(true);
  });

  it('does not cancel early', async () => {
    jest.useFakeTimers();
    let signal: AbortSignal | undefined;
    const result = withDeadline(5000, async (s) => {
      signal = s;
      await new Promise((r) => setTimeout(r, 4000));
      return 'late but in time';
    });
    await jest.advanceTimersByTimeAsync(4100);
    await expect(result).resolves.toBe('late but in time');
    expect(signal?.aborted).toBe(false);
  });

  it('a timer that fires at once (as in other tests) does not cancel anything', async () => {
    instantTimers();
    await expect(withDeadline(5000, async () => 'fine')).resolves.toBe('fine');
  });
});

describe('a website that never answers', () => {
  it('ends with a clear message after the deadline instead of loading for ever', async () => {
    jest.useFakeTimers();
    const f = hangingFetch();
    const result = getHtmlText('https://slow.test/chapter', 'SlowSite');
    const check = expect(result).rejects.toThrow('SlowSite took too long to answer. Try again.');
    await jest.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS + 500);
    await check;
    expect(f).toHaveBeenCalledTimes(1);
    expect(f.mock.calls[0][1]?.signal).toBeDefined();
  });

  it('a failed (timed out) page is not kept: the next ask goes to the website again', async () => {
    jest.useFakeTimers();
    hangingFetch();
    const first = getHtmlText('https://slow2.test/chapter', 'SlowSite');
    const caught = first.catch((e) => e);
    await jest.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS + 500);
    expect(await caught).toBeInstanceOf(Error);

    const f = mockFetch([['slow2.test', '<p>back</p>']]);
    const second = getHtmlText('https://slow2.test/chapter', 'SlowSite');
    await jest.advanceTimersByTimeAsync(1000);
    await expect(second).resolves.toContain('back');
    expect(f).toHaveBeenCalledTimes(1);
  });
});

describe('automatic retry of a page picture', () => {
  it('tries again twice, then gives up', () => {
    expect(retryDelay(0)).toBe(RETRY_DELAYS_MS[0]);
    expect(retryDelay(1)).toBe(RETRY_DELAYS_MS[1]);
    expect(retryDelay(2)).toBeNull();
    expect(retryDelay(9)).toBeNull();
  });
  it('waits a little longer each time, and a stalled picture counts as failed after a while', () => {
    expect(RETRY_DELAYS_MS[1]).toBeGreaterThan(RETRY_DELAYS_MS[0]);
    expect(STALL_MS).toBeGreaterThanOrEqual(15_000);
  });
  it('ignores a negative count', () => {
    expect(retryDelay(-1)).toBeNull();
  });
});
