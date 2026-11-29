/**
 * Large trees for tests that hold the hot paths to a time budget: one window with thousands
 * of tabs, side by side or each below the one before. A budget is generous (several times
 * what it takes today, also with coverage on a slow machine), so it fails on work that grows
 * quadratically with the size, not on a busy machine: a step over its budget is measured
 * against the machine as it is at that moment (`allowedMs`), and the files that measure time
 * set a test timeout far above the sum of their budgets (`LONG_TEST_MS`), so that only a
 * budget fails them, with a message that names the step and the time.
 */
import { expect } from 'vitest';
import { Tree } from '../tree/tree';
import { ROOT_ID, type ListId, type NodeId } from '../tree/types';

/**
 * The test timeout of a file that measures time (`vi.setConfig({ testTimeout: LONG_TEST_MS })`
 * at its top): Vitest's default of five seconds is below what the budgets of one test add up
 * to, and would stop it on a busy machine before any budget could speak.
 */
export const LONG_TEST_MS = 120_000;

/**
 * What `machineUnit` takes on the machine the budgets were set on, with nothing else running.
 * A budget in milliseconds means that machine.
 */
export const UNIT_MS = 15;

/**
 * The most a busy or slow machine stretches a budget. Work that grows quadratically takes
 * hundreds of times its budget at the sizes measured here, so it still fails.
 */
export const MOST_STRETCH = 20;

/**
 * On a machine that is slower now, a single step is hit harder than the average of the many
 * rounds the machine is measured with (one slice of waiting counts fully for it): it may
 * take this many times the slowdown measured.
 */
export const BUSY_MARGIN = 3;

/** The longest the machine is measured for one step over its budget. */
const LONGEST_MEASURE_MS = 2000;

/**
 * A fixed piece of work of the kind the budgets measure (texts made, a map filled, a sort),
 * done again and again for about `forMs` (three times at least): how long one takes now on
 * average, in milliseconds. Measured as long as the budget of the step, a machine that is
 * busy on and off is seen as the step saw it.
 */
export function machineUnit(forMs = 0): number {
  const started = performance.now();
  const until = started + Math.min(forMs, LONGEST_MEASURE_MS);
  let rounds = 0;
  let found = 0;
  while (rounds < 3 || performance.now() < until) {
    const seen = new Map<string, number>();
    for (let i = 0; i < 40_000; i++) seen.set(`entry ${(i * 7919) % 40_009}`, i);
    const keys = [...seen.keys()].sort();
    for (const key of keys) if (key.toUpperCase().includes('99')) found += seen.get(key)!;
    rounds++;
  }
  return found > 0 ? (performance.now() - started) / rounds : Infinity;
}

/**
 * The time a step with the budget `budgetMs` may take on a machine on which the unit takes
 * `unitMs` now: the budget, stretched by how much slower the machine is than the one the
 * budgets were set on (and by `BUSY_MARGIN`, as a single step varies more than the
 * measure); never less than the budget, never more than `MOST_STRETCH` times it.
 */
export function allowedMs(budgetMs: number, unitMs: number): number {
  const slower = Number.isFinite(unitMs) ? unitMs / UNIT_MS : 1;
  if (slower <= 1) return budgetMs;
  return budgetMs * Math.min(MOST_STRETCH, slower * BUSY_MARGIN);
}

/**
 * Expects that a step that took `took` ms stayed in its budget. Only a step over the plain
 * budget measures the machine (`unit`), so a quick run costs nothing.
 */
export function expectInBudget(
  label: string,
  budgetMs: number,
  took: number,
  unit: (forMs: number) => number = machineUnit,
): void {
  if (took < budgetMs) return;
  const unitMs = unit(budgetMs);
  const allowed = allowedMs(budgetMs, unitMs);
  expect(
    took,
    `${label}: took ${Math.round(took)} ms, budget ${budgetMs} ms (${Math.round(allowed)} ms on this machine now: its unit takes ${Math.round(unitMs)} ms, ${UNIT_MS} ms where the budgets were set)`,
  ).toBeLessThan(allowed);
}

/** Runs `run`, expects it to take less than `budgetMs`, and gives what it returned. */
export function withinBudget<T>(label: string, budgetMs: number, run: () => T): T {
  const started = performance.now();
  const result = run();
  expectInBudget(label, budgetMs, performance.now() - started);
  return result;
}

/** The same for work that waits. */
export async function withinBudgetAsync<T>(
  label: string,
  budgetMs: number,
  run: () => Promise<T>,
): Promise<T> {
  const started = performance.now();
  const result = await run();
  expectInBudget(label, budgetMs, performance.now() - started);
  return result;
}

const WORDS = ['alpha', 'kafka', 'svelte', 'python', 'news', 'recipe', 'travel', 'music'];

/**
 * A tree of the size the tests should be measured with (CONTRIBUTING.md, "Tests"):
 * `windows` saved windows with `tabs` saved tabs each, every fifth window named, every
 * ninth archived; titles and addresses of a few words that repeat.
 */
export function largeTree(windows = 450, tabs = 25): Tree {
  const tree = Tree.empty();
  const entries: Parameters<Tree['insertAll']>[0][number][] = [];
  let n = 0;
  for (let w = 0; w < windows; w++) {
    entries.push({
      node: {
        id: `w${w}`,
        type: 'window',
        chromeWindowId: null,
        createdAt: 1_700_000_000_000 + w,
        ...(w % 5 === 0 ? { name: `Project ${WORDS[w % WORDS.length]} ${w}` } : {}),
        ...(w % 9 === 0 ? { archivedAt: 1_700_000_100_000 + w } : {}),
      },
      parentId: ROOT_ID,
    });
    for (let t = 0; t < tabs; t++, n++) {
      entries.push({
        node: {
          id: `w${w}t${t}`,
          type: 'tab',
          chromeTabId: null,
          url: `https://site${n % 97}.example.com/${WORDS[n % WORDS.length]}/article-${n}`,
          title: `${WORDS[(n * 7) % WORDS.length]} Story number ${n} about ${WORDS[(n * 3) % WORDS.length]}`,
          pinned: false,
          active: false,
        },
        parentId: `w${w}`,
      });
    }
  }
  tree.insertAll(entries);
  return tree;
}

/** The ids of the tabs `oneWindow` makes, in the order they are in. */
export const tabIds = (count: number): NodeId[] => Array.from({ length: count }, (_, i) => `t${i}`);

/**
 * A tree with one saved window `w` and `count` saved tabs: side by side in the window
 * (`wide`), or each below the one before (`deep`).
 */
export function oneWindow(count: number, shape: 'wide' | 'deep', listId?: ListId): Tree {
  const tree = Tree.empty();
  tree.insert(
    {
      id: 'w',
      type: 'window',
      chromeWindowId: null,
      createdAt: 1,
      ...(listId !== undefined ? { listId } : {}),
    },
    ROOT_ID,
  );
  const ids = tabIds(count);
  tree.insertAll(
    ids.map((id, i) => ({
      node: {
        id,
        type: 'tab' as const,
        chromeTabId: null,
        url: `https://example.com/${i}`,
        title: `Page ${i}`,
        pinned: false,
        active: false,
      },
      parentId: shape === 'deep' && i > 0 ? ids[i - 1]! : 'w',
    })),
  );
  return tree;
}
