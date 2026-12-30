import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { whenSlow } from '@/lib/whenSlow';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const after = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

describe('whenSlow', () => {
  it('avisa solo si el trabajo tarda más del límite', async () => {
    const slow = vi.fn();
    const fast = whenSlow(after(999), 1000, slow);
    await vi.advanceTimersByTimeAsync(5000);
    await fast;
    expect(slow).not.toHaveBeenCalled();

    void whenSlow(after(3000), 1000, slow);
    await vi.advanceTimersByTimeAsync(999);
    expect(slow).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(slow).toHaveBeenCalledTimes(1);
  });
});
