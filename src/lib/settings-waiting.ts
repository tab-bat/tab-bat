/**
 * Settings from another device that wait for the user (decision 0013): a change from a storage location that a settings file would be shown with a warning for is
 * not taken in by itself. It is kept here, with its time and the device it came from, until
 * the user takes it over or keeps the value of this device. Only portable settings, never
 * anything of a private window.
 */
import { isRecord, isStamp, own, setOwn } from './guards';
import { MAX_DEVICE_NAME_LENGTH } from './limits';
import {
  isPortableKey,
  sameSetting,
  settingsChanges,
  type PortableGroup,
  type SyncedSetting,
} from './portable-settings';
import { checkPortable } from './portable-values';

/** A change waiting: the value from elsewhere, its time, and the device's name if known. */
export interface WaitingSetting {
  v: unknown;
  t: number;
  from?: string;
}

/** The changes waiting, by setting. */
export type Waiting = Record<string, WaitingSetting>;

/**
 * The changes the user chose not to take ("keep mine"), by setting: the time of the value
 * refused. That value, and an older one, is not offered again; a newer one is.
 */
export type Refused = Record<string, number>;

/** One change as the user picks it: the setting and the time of the value they saw. */
export interface WaitingPick {
  key: string;
  t: number;
}

/**
 * The changes waiting as stored (older stored data counts as outside): only settings that
 * travel, with a value that fits, a time and a name of a device's length.
 */
export function waitingOf(stored: unknown): Waiting {
  const waiting: Waiting = {};
  if (!isRecord(stored)) return waiting;
  for (const [key, entry] of Object.entries(stored)) {
    if (!isPortableKey(key) || !isRecord(entry) || !isStamp(entry.t)) continue;
    const value = checkPortable(key, entry.v);
    if (value === undefined) continue;
    const from =
      typeof entry.from === 'string' && entry.from.length <= MAX_DEVICE_NAME_LENGTH
        ? entry.from
        : undefined;
    setOwn(waiting, key, { v: value, t: entry.t, ...(from ? { from } : {}) });
  }
  return waiting;
}

/** The refused changes as stored: only settings that travel, each with a time. */
export function refusedOf(stored: unknown): Refused {
  const refused: Refused = {};
  if (!isRecord(stored)) return refused;
  for (const [key, t] of Object.entries(stored)) {
    if (isPortableKey(key) && isStamp(t)) setOwn(refused, key, t);
  }
  return refused;
}

/** The picks of the settings page: settings that travel, each with a time. */
export function picksOf(value: unknown): WaitingPick[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((pick: unknown) =>
    isRecord(pick) && typeof pick.key === 'string' && isPortableKey(pick.key) && isStamp(pick.t)
      ? [{ key: pick.key, t: pick.t }]
      : [],
  );
}

const refusedAt = (refused: Refused, key: string) => own(refused, key) ?? -1;

/** The changes waiting without those of `gone`. */
function without(waiting: Waiting, gone: readonly (readonly [string, unknown])[]): Waiting {
  const names = new Set(gone.map(([key]) => key));
  return Object.fromEntries(Object.entries(waiting).filter(([key]) => !names.has(key)));
}

/**
 * The changes waiting with those a round just held back. A newer value replaces a waiting
 * one; an older one, and one the user refused (or an older one), is not offered. Nothing new
 * gives the same object, so that nothing is written.
 */
export function withHeld(
  waiting: Waiting,
  refused: Refused,
  held: Record<string, SyncedSetting>,
): Waiting {
  let next = waiting;
  for (const [key, entry] of Object.entries(held)) {
    if (!isPortableKey(key) || !isStamp(entry.t)) continue;
    if (refusedAt(refused, key) >= entry.t) continue;
    const there = own(waiting, key);
    if (there && (there.t > entry.t || (there.t === entry.t && sameSetting(there.v, entry.v)))) {
      continue;
    }
    if (next === waiting) next = { ...waiting };
    setOwn(next, key, { v: entry.v, t: entry.t, ...(entry.d ? { from: entry.d } : {}) });
  }
  return next;
}

/**
 * The changes that still wait: not those already in effect here, those of a setting changed
 * here since (at or after their time), or those refused. Nothing gone gives the same object.
 */
export function stillWaiting(
  waiting: Waiting,
  effective: Record<string, unknown>,
  times: Record<string, number>,
  refused: Refused,
): Waiting {
  const gone = Object.entries(waiting).filter(
    ([key, entry]) =>
      (own(times, key) ?? 0) >= entry.t ||
      sameSetting(own(effective, key), entry.v) ||
      refusedAt(refused, key) >= entry.t,
  );
  if (gone.length === 0) return waiting;
  return without(waiting, gone);
}

/**
 * Of the picks, the changes still waiting as they were picked: a newer value that came
 * meanwhile was not seen, and is not taken or refused by this pick.
 */
export function picked(waiting: Waiting, picks: readonly WaitingPick[]): Waiting {
  const chosen: Waiting = {};
  for (const pick of picks) {
    const entry = own(waiting, pick.key);
    if (entry && entry.t === pick.t) setOwn(chosen, pick.key, entry);
  }
  return chosen;
}

/** The changes waiting without those done (taken or refused), unless a newer one came since. */
export function withoutDone(waiting: Waiting, done: Waiting): Waiting {
  const gone = Object.entries(done).filter(([key, entry]) => own(waiting, key)?.t === entry.t);
  if (gone.length === 0) return waiting;
  return without(waiting, gone);
}

/** The refusals with those of `done`; a later refusal stays. */
export function withRefused(refused: Refused, done: Waiting): Refused {
  const newer = Object.entries(done).filter(([key, entry]) => refusedAt(refused, key) < entry.t);
  if (newer.length === 0) return refused;
  const next = { ...refused };
  for (const [key, entry] of newer) setOwn(next, key, entry.t);
  return next;
}

/** One change waiting as the settings page and the tree show it. */
export interface WaitingChange {
  key: string;
  group: PortableGroup;
  from: unknown;
  to: unknown;
  at: number;
  device?: string;
}

/**
 * The changes waiting, against the values in effect here, oldest first; their marks come from
 * `changeWarning` where they are shown.
 */
export function waitingChanges(
  waiting: Waiting,
  effective: Record<string, unknown>,
): WaitingChange[] {
  const values = Object.fromEntries(Object.entries(waiting).map(([key, entry]) => [key, entry.v]));
  return settingsChanges(effective, values)
    .flatMap((change) => {
      const entry = own(waiting, change.key);
      if (!entry) return [];
      return [{ ...change, at: entry.t, ...(entry.from ? { device: entry.from } : {}) }];
    })
    .sort((a, b) => a.at - b.at);
}

/**
 * What the tree says about changes that wait: how many, when one came that it has not said
 * yet (newer than `shownUpTo`); undefined when there is nothing new to say.
 */
export function waitingNotice(
  stored: unknown,
  shownUpTo: number,
): { count: number; newest: number } | undefined {
  const entries = Object.values(waitingOf(stored));
  const newest = Math.max(0, ...entries.map((entry) => entry.t));
  return entries.length > 0 && newest > shownUpTo ? { count: entries.length, newest } : undefined;
}
