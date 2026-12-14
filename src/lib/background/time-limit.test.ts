import { describe, expect, it } from 'vitest';
import { inTime, type Timer } from './time-limit';

/** A timer the test runs by hand: `fire` runs what is still waiting. */
function handTimer() {
  const waiting: { run: () => void; ms: number; stopped: boolean }[] = [];
  const timer: Timer = (run, ms) => {
    const entry = { run, ms, stopped: false };
    waiting.push(entry);
    return () => {
      entry.stopped = true;
    };
  };
  const fire = () => {
    for (const entry of waiting) if (!entry.stopped) entry.run();
  };
  return { timer, waiting, fire };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('a browser call with a time limit', () => {
  it('in time: its answer, the timer stopped, nothing late', async () => {
    const { timer, waiting } = handTimer();
    const late: number[] = [];
    const answer = inTime(Promise.resolve(7), 1000, { timer, late: (v) => late.push(v) });
    await expect(answer).resolves.toEqual({ done: true, value: 7 });
    expect(waiting).toEqual([expect.objectContaining({ ms: 1000, stopped: true })]);
    expect(late).toEqual([]);
  });

  it('its error in time: thrown, the timer stopped', async () => {
    const { timer, waiting } = handTimer();
    const answer = inTime(Promise.reject(new Error('refused')), 1000, { timer, late: () => {} });
    await expect(answer).rejects.toThrow('refused');
    expect(waiting[0]?.stopped).toBe(true);
  });

  it('past the limit: not done; an answer that still comes goes to `late`', async () => {
    const { timer, fire } = handTimer();
    const work = deferred<number>();
    const late: number[] = [];
    const answer = inTime(work.promise, 1000, { timer, late: (v) => late.push(v) });
    fire();
    await expect(answer).resolves.toEqual({ done: false });
    expect(late).toEqual([]);
    work.resolve(9);
    await flush();
    expect(late).toEqual([9]);
  });

  it('past the limit, then an error: dropped, nothing late', async () => {
    const { timer, fire } = handTimer();
    const work = deferred<number>();
    const late: number[] = [];
    const answer = inTime(work.promise, 1000, { timer, late: (v) => late.push(v) });
    fire();
    await expect(answer).resolves.toEqual({ done: false });
    work.reject(new Error('gone'));
    await flush();
    expect(late).toEqual([]);
  });

  it('an error that is not an Error object in time: thrown as an Error with its text', async () => {
    const { timer, waiting } = handTimer();
    const answer = inTime(Promise.reject('refused as text'), 1000, { timer, late: () => {} });
    await expect(answer).rejects.toThrow(new Error('refused as text'));
    expect(waiting[0]?.stopped).toBe(true);
  });

  it('past the limit, then an error that is not an Error object: still dropped', async () => {
    const { timer, fire } = handTimer();
    const work = deferred<number>();
    const late: number[] = [];
    const answer = inTime(work.promise, 1000, { timer, late: (v) => late.push(v) });
    fire();
    await expect(answer).resolves.toEqual({ done: false });
    work.reject('gone as text');
    await flush();
    expect(late).toEqual([]);
  });
});
