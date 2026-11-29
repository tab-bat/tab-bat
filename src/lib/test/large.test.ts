/**
 * The time budgets of the tests with large trees (`large.ts`): a budget is stretched by how
 * busy the machine is at that moment, within a bound, so that it fails on work that grew and
 * not on a machine that is busy.
 */
import { describe, expect, it } from 'vitest';
import {
  allowedMs,
  BUSY_MARGIN,
  expectInBudget,
  machineUnit,
  MOST_STRETCH,
  UNIT_MS,
  withinBudget,
  withinBudgetAsync,
} from './large';

describe('allowedMs', () => {
  it('the budget itself on the machine the budgets were set on, and on a faster one', () => {
    expect(allowedMs(400, UNIT_MS)).toBe(400);
    expect(allowedMs(400, UNIT_MS / 4)).toBe(400);
    expect(allowedMs(400, 0)).toBe(400);
  });

  it('stretched by how much slower the machine is now', () => {
    expect(allowedMs(400, UNIT_MS * 3)).toBe(1200 * BUSY_MARGIN);
    expect(allowedMs(1000, UNIT_MS * 1.5)).toBe(1500 * BUSY_MARGIN);
  });

  it('never more than the bound, whatever the machine says', () => {
    expect(allowedMs(400, UNIT_MS * 1000)).toBe(400 * MOST_STRETCH);
    expect(allowedMs(400, Infinity)).toBe(400);
    expect(allowedMs(400, NaN)).toBe(400);
  });
});

describe('expectInBudget', () => {
  const never = () => {
    throw new Error('the machine is not measured for a step in its budget');
  };

  it('a step in its budget passes, without measuring the machine', () => {
    expect(() => expectInBudget('step', 400, 399, never)).not.toThrow();
  });

  it('a step over its budget on a machine that is not busy fails, and names step and time', () => {
    expect(() => expectInBudget('"kafka"', 400, 450, () => UNIT_MS)).toThrow(
      /"kafka": took 450 ms, budget 400 ms/,
    );
  });

  it('the same step on a machine twice as slow now passes', () => {
    expect(() => expectInBudget('step', 400, 450, () => UNIT_MS * 2)).not.toThrow();
    const allowed = 800 * BUSY_MARGIN;
    expect(() => expectInBudget('step', 400, allowed - 1, () => UNIT_MS * 2)).not.toThrow();
    expect(() => expectInBudget('step', 400, allowed, () => UNIT_MS * 2)).toThrow(
      new RegExp(`${allowed} ms on this`),
    );
  });

  it('work that grew a hundredfold fails on any machine', () => {
    expect(() => expectInBudget('step', 400, 40_000, () => UNIT_MS * 1000)).toThrow(/took 40000/);
  });
});

describe('withinBudget', () => {
  it('gives what the step returned', async () => {
    expect(withinBudget('step', 1000, () => 7)).toBe(7);
    expect(await withinBudgetAsync('step', 1000, () => Promise.resolve('x'))).toBe('x');
  });

  it('fails a step far over its budget', async () => {
    const slow = () => {
      const until = performance.now() + 30;
      while (performance.now() < until);
    };
    // A budget of one millisecond, stretched at most to the bound: 30 ms is over it.
    expect(MOST_STRETCH).toBeLessThan(30);
    expect(() => withinBudget('slow', 1, slow)).toThrow(/slow: took/);
    await expect(withinBudgetAsync('slow', 1, () => Promise.resolve(slow()))).rejects.toThrow(
      /slow: took/,
    );
  });
});

describe('machineUnit', () => {
  it('measures a time above zero', () => {
    const unit = machineUnit();
    expect(unit).toBeGreaterThan(0);
  });
});
