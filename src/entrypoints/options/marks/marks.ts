import { getContext, setContext } from 'svelte';
import type { PortableGroup } from '@/lib/portable-settings';

/** What the sync marks need: whether a storage location exists, and the settings sync. */
export interface SyncView {
  storage: boolean;
  own: boolean;
  groups: PortableGroup[];
}

/**
 * The marks at the settings: the sync switch at a section's heading, "this device only",
 * the defaults. Set by the settings page; a part shown without it (a test, another page)
 * shows no marks.
 */
export interface Marks {
  /** False inside a section whose heading already says "this device only". */
  deviceOnly: boolean;
  /** Reactive: follows the storage locations and the settings sync. */
  sync: SyncView;
}

const KEY = Symbol('setting-marks');

export const marksOf = (): Marks | undefined => getContext<Marks | undefined>(KEY);

/** Marks for every setting below the calling component. */
export function showMarks(sync: SyncView): void {
  setContext<Marks>(KEY, { deviceOnly: true, sync });
}

/** No "this device only" at each setting below: the section heading says it once. */
export function markedAtHeading(): void {
  const marks = marksOf();
  if (marks) setContext<Marks>(KEY, { ...marks, deviceOnly: false });
}
