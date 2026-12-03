import { interleaveBy, runPool, withTimeout } from '../utils/async';

describe('withTimeout', () => {
  afterEach(() => jest.useRealTimers());

  it('passes the result through when it is in time', async () => {
    await expect(withTimeout(Promise.resolve(5), 1000)).resolves.toBe(5);
  });
  it('passes an error through', async () => {
    await expect(withTimeout(Promise.reject(new Error('boom')), 1000)).rejects.toThrow('boom');
  });
  it('rejects when it takes too long', async () => {
    jest.useFakeTimers();
    const result = withTimeout(new Promise(() => {}), 500, 'too slow');
    const check = expect(result).rejects.toThrow('too slow');
    await jest.advanceTimersByTimeAsync(600);
    await check;
  });
});

describe('runPool', () => {
  it('runs every item and never more than `limit` at once', async () => {
    let running = 0;
    let peak = 0;
    const seen: number[] = [];
    await runPool([1, 2, 3, 4, 5, 6, 7], 3, async (n) => {
      running++;
      peak = Math.max(peak, running);
      await new Promise((r) => setTimeout(r, 5));
      seen.push(n);
      running--;
    });
    expect(seen.sort()).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(peak).toBe(3);
  });
  it('handles an empty list and a limit larger than the list', async () => {
    await runPool([], 4, async () => {});
    const seen: number[] = [];
    await runPool([1, 2], 10, async (n) => void seen.push(n));
    expect(seen.sort()).toEqual([1, 2]);
  });
});

describe('interleaveBy', () => {
  it('alternates between groups and keeps each group in order', () => {
    const items = ['a1', 'a2', 'a3', 'b1', 'c1', 'c2'];
    expect(interleaveBy(items, (x) => x[0])).toEqual(['a1', 'b1', 'c1', 'a2', 'c2', 'a3']);
  });
  it('returns the same items', () => {
    expect(interleaveBy([], (x: string) => x)).toEqual([]);
    expect(interleaveBy(['x', 'y'], () => 'same')).toEqual(['x', 'y']);
  });
});
