/**
 * Labs: experiments the user can switch on or off in the settings (the "Labs" section,
 * on the page "Advanced"). Each is a switch with a default; what is stored is only the user's own
 * choice per experiment, so that a later version can change a default without overriding a
 * choice made. They stay on this device: not in settings files, setup codes or storage
 * locations, since an experiment may behave differently on another machine. See decision 0013.
 *
 * While there is no experiment, the settings show no Labs section; what is still stored for
 * experiments that were dropped or graduated is ignored.
 */
import { isRecord, own, setOwn } from './guards';

/** What an experiment is: a switch with a default. */
type Catalog = Record<string, { default: boolean }>;

/** The experiments, in the order the settings show them, with their default. */
export const LABS = {} as const satisfies Catalog;

export type LabId = keyof typeof LABS & string;
export const LAB_IDS = Object.keys(LABS) as LabId[];

/** Which experiments are on: each one, its default where the user made no choice. */
export type Labs<C extends Catalog = typeof LABS> = Record<keyof C & string, boolean>;

/** The user's choices as stored: only experiments switched on or off by hand. */
export type LabChoices<C extends Catalog = typeof LABS> = Partial<Labs<C>>;

/**
 * The stored choices, checked: written by this or an older or newer version. Only known
 * experiments with a yes or no count; an experiment that was dropped is left out. The
 * catalog is the experiments of this version (another one only in tests).
 */
export function labChoices<C extends Catalog = typeof LABS>(
  stored: unknown,
  catalog: C = LABS as C,
): LabChoices<C> {
  const choices: Record<string, boolean> = {};
  if (!isRecord(stored)) return choices as LabChoices<C>;
  for (const [key, value] of Object.entries(stored)) {
    if (Object.hasOwn(catalog, key) && typeof value === 'boolean') setOwn(choices, key, value);
  }
  return choices as LabChoices<C>;
}

/** Which experiments are on, from what is stored. */
export function labsOf<C extends Catalog = typeof LABS>(
  stored: unknown,
  catalog: C = LABS as C,
): Labs<C> {
  const choices: Record<string, boolean | undefined> = labChoices(stored, catalog);
  return Object.fromEntries(
    Object.entries(catalog).map(([id, lab]) => [id, own(choices, id) ?? lab.default]),
  ) as Labs<C>;
}

/** The choices with one experiment switched on or off; kept even where it is the default. */
export function withLab<C extends Catalog = typeof LABS>(
  stored: unknown,
  id: keyof C & string,
  on: boolean,
  catalog: C = LABS as C,
): LabChoices<C> {
  return { ...labChoices(stored, catalog), [id]: on };
}

/** Whether an experiment starts switched on ("On at first" in the settings). */
export function startsOn(id: string, catalog: Catalog = LABS): boolean {
  return Object.hasOwn(catalog, id) && catalog[id]!.default;
}
