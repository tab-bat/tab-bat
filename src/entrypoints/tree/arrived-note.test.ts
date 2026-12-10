import { describe, expect, it } from 'vitest';
import { t } from '@/lib/i18n';
import type { ListStatus } from '@/lib/settings';
import type { ListInfo } from '@/lib/tree/lists';
import { listId } from '@/lib/tree/test-tree';
import type { ListId } from '@/lib/tree/types';
import { ArrivedNote, type ArrivedNoteDeps, type ArrivedNoteView } from './arrived-note';

type Shown = Parameters<ArrivedNoteView['showNotice']>;

const MAIN = listId('list-main');
const TRIP = listId('list-trip');
const LOCKED = listId('list-locked');

/** A view that keeps the notices it was given; the last one is its notice. */
function view(notice?: string) {
  const shown: Shown[] = [];
  const v: ArrivedNoteView & { notice: string | undefined; shown: Shown[] } = {
    notice,
    shown,
    showNotice: (...args) => {
      shown.push(args);
      v.notice = args[0];
    },
  };
  return v;
}

/** A stored value that tells its watchers when it is set. */
function stored<T>(value: T, fail = false) {
  const watchers = new Set<() => void>();
  return {
    getValue: () => (fail ? Promise.reject(new Error('gone')) : Promise.resolve(value)),
    watch: (callback: () => void) => {
      watchers.add(callback);
      return () => watchers.delete(callback);
    },
    set: (next: T) => {
      value = next;
      for (const watcher of watchers) watcher();
    },
    watching: () => watchers.size,
  };
}

function deps({ failRead = false }: { failRead?: boolean } = {}) {
  const lists: ListInfo[] = [
    { id: MAIN, name: 'Main' },
    { id: TRIP, name: 'Trip' },
    { id: LOCKED, name: '', private: true },
  ];
  const seen: ListId[][] = [];
  const opened: string[] = [];
  const d = {
    arrived: stored<unknown>([TRIP, LOCKED], failRead),
    lists: stored(lists),
    status: stored<Record<string, ListStatus>>({ [TRIP]: 'unloaded', [LOCKED]: 'unloaded' }),
    hidden: stored<ListId[]>([]),
    seen: (ids: ListId[]) => {
      seen.push(ids);
      return Promise.resolve();
    },
    showLists: () => void opened.push('lists'),
  } satisfies ArrivedNoteDeps;
  return { d, seen, opened };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('the note on lists that arrived later, in the Tab-Bat window', () => {
  it('says how many arrived, names none, and leads to Settings → Lists', async () => {
    const { d, opened, seen } = deps();
    const v = view();
    await new ArrivedNote(v, d).check();
    expect(v.shown).toHaveLength(1);
    const [message, options] = v.shown[0]!;
    expect(message).toBe(t.tree.listsArrived(2));
    expect(message).not.toContain('Trip');
    expect(options.action?.label).toBe(t.tree.listsArrivedShow);
    options.action?.run();
    expect(opened).toEqual(['lists']);
    // "Show" is not "seen": the settings still say it.
    expect(seen).toEqual([]);
  });

  it('closed with its ×: the background is told which lists it named', async () => {
    const { d, seen } = deps();
    const v = view();
    await new ArrivedNote(v, d).check();
    v.shown[0]![1].onClose?.();
    expect(seen).toEqual([[TRIP, LOCKED]]);
  });

  it('once per view for the same lists; again when another list arrives', async () => {
    const { d } = deps();
    const v = view();
    const note = new ArrivedNote(v, d);
    const stop = note.watch();
    await settle();
    expect(v.shown).toHaveLength(1);
    v.notice = undefined;
    // A change that brings no new list: nothing more.
    d.status.set({ [TRIP]: 'unloaded', [LOCKED]: 'unloaded', [MAIN]: 'active' });
    await settle();
    expect(v.shown).toHaveLength(1);
    d.status.set({ [TRIP]: 'unloaded', [LOCKED]: 'unloaded', [MAIN]: 'unloaded' });
    d.arrived.set([TRIP, LOCKED, MAIN]);
    await settle();
    expect(v.shown).toHaveLength(2);
    expect(v.shown[1]![0]).toBe(t.tree.listsArrived(3));
    stop();
    expect(d.arrived.watching()).toBe(0);
  });

  it('nothing arrived, a list loaded since, or one hidden here: no notice', async () => {
    const { d } = deps();
    d.arrived.set([]);
    const v = view();
    await new ArrivedNote(v, d).check();
    d.arrived.set([TRIP]);
    d.status.set({ [TRIP]: 'passive' });
    await new ArrivedNote(v, d).check();
    d.status.set({ [TRIP]: 'unloaded' });
    d.hidden.set([TRIP]);
    await new ArrivedNote(v, d).check();
    expect(v.shown).toEqual([]);
  });

  it('another notice showing is not covered; the next change tries again', async () => {
    const { d } = deps();
    const v = view('Something else');
    const note = new ArrivedNote(v, d);
    await note.check();
    expect(v.shown).toEqual([]);
    v.notice = undefined;
    await note.check();
    expect(v.shown).toHaveLength(1);
  });

  it('not readable: no notice, and nothing thrown', async () => {
    const { d } = deps({ failRead: true });
    const v = view();
    await expect(new ArrivedNote(v, d).check()).resolves.toBeUndefined();
    expect(v.shown).toEqual([]);
  });
});
