/**
 * Labs: experiments the user can switch on or off in the settings (the "Labs" section,
 * last on the page). Each is a switch with a default; what is stored is only the user's own
 * choice per experiment, so that a later version can change a default without overriding a
 * choice made. They stay on this device: not in settings files, setup codes or the browser's
 * sync, since an experiment may behave differently on another machine. See decision 0069.
 */
import { isRecord } from './guards';

/** The experiments, in the order the settings show them, with their default. */
export const LABS = {
  /** Windows out of view are not drawn (CSS `content-visibility`) until they come near. */
  skipOffscreen: { default: false },
  /** Only the rows near the view are in the page (a virtual list). */
  virtualTree: { default: false },
} as const satisfies Record<string, { default: boolean }>;

export type LabId = keyof typeof LABS;
export const LAB_IDS = Object.keys(LABS) as LabId[];

/** Which experiments are on: each one, its default where the user made no choice. */
export type Labs = Record<LabId, boolean>;

/** The user's choices as stored: only experiments switched on or off by hand. */
export type LabChoices = Partial<Record<LabId, boolean>>;

const isLabId = (key: string): key is LabId => Object.hasOwn(LABS, key);

/**
 * The stored choices, checked: written by this or an older or newer version. Only known
 * experiments with a yes or no count; an experiment that was dropped is left out.
 */
export function labChoices(stored: unknown): LabChoices {
  const choices: LabChoices = {};
  if (!isRecord(stored)) return choices;
  for (const [key, value] of Object.entries(stored)) {
    if (isLabId(key) && typeof value === 'boolean') choices[key] = value;
  }
  return choices;
}

/** Which experiments are on, from what is stored. */
export function labsOf(stored: unknown): Labs {
  const choices = labChoices(stored);
  return Object.fromEntries(LAB_IDS.map((id) => [id, choices[id] ?? LABS[id].default])) as Labs;
}

/** The choices with one experiment switched on or off; kept even where it is the default. */
export function withLab(stored: unknown, id: LabId, on: boolean): LabChoices {
  return { ...labChoices(stored), [id]: on };
}
