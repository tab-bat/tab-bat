/**
 * Labs: experiments the user can try in the settings (the "Labs" section, on the page
 * "Advanced"). Each is a switch (on or off) or a choice among a few options, with a default;
 * what is stored is only the user's own choice per experiment, so that a later version can
 * change a default without overriding a choice made. They stay on this device: not in
 * settings files, setup codes or storage locations, since an experiment may behave
 * differently on another machine. See decision 0013.
 *
 * While there is no experiment, the settings show no Labs section; what is still stored for
 * experiments that were dropped or graduated is ignored.
 */
import { isRecord, own, setOwn } from './guards';

/** A switch: on or off. */
interface SwitchLab {
  readonly default: boolean;
}

/** A choice among options; the first is how Tab-Bat behaves without the experiment. */
interface ChoiceLab {
  readonly options: readonly string[];
  readonly default: string;
}

type Lab = SwitchLab | ChoiceLab;

/** What the experiments are: each a switch or a choice, with a default. */
type Catalog = Record<string, Lab>;

/**
 * The experiments, in the order the settings show them, with their default. The ones for
 * dragging in the tree (`drop…`) each try one way of making it easier; all off means dragging
 * as before. The ones for getting titles (`titles…`) change where and how the pages open.
 */
export const LABS = {
  /**
   * Faint drop places on the rows around the pointer while dragging, or a preview where the
   * entries would land: a faint copy of them, or a slot in the accent color.
   */
  dropPlaces: {
    options: ['off', 'one', 'two', 'three', 'threeLines', 'preview', 'placeholder'],
    default: 'off',
  },
  /** How a row is split into before, into and after. */
  dropZones: { options: ['quarters', 'thirds'], default: 'quarters' },
  /** "After A" and "before B" as one place in the gap between the rows. */
  dropGap: { default: false },
  /** The place changes only a few pixels past a border. */
  dropSteady: { default: false },
  /** The width of the drop mark. */
  dropWidth: { options: ['two', 'three'], default: 'two' },
  /** A label at the pointer saying where the entries land, also for screen readers. */
  dropLabel: { default: false },
  /** Collapsed entries open while the pointer rests on them. */
  dropOpen: { options: ['off', 'short', 'medium', 'long'], default: 'off' },
  /** Even scrolling at the top and bottom edge while dragging. */
  dropScroll: { default: false },
  /** At the end of a block, the pointer's horizontal place picks the level. */
  dropLevel: { default: false },
  /** Places where nothing may be dropped are greyed out while dragging. */
  dropGreyed: { default: false },
  /**
   * The block the entries would land in, shown after a short rest on it: tinted, or a bar at
   * its indent, or both.
   */
  dropBlock: { options: ['off', 'tint', 'bar', 'barTint'], default: 'off' },
  /** A small chip as the image at the pointer instead of the browser's picture of the row. */
  dropChip: { default: false },
  /** The dragged rows fold away while dragging, so that their gap closes. */
  dropFold: { default: false },
  /**
   * Getting titles of saved tabs opens a few pages at once, each in a tab of its own, instead
   * of one tab that goes through all pages (`title-run.ts`).
   */
  titlesParallel: { default: false },
  /**
   * Getting titles opens the pages in a minimized private window, only where Tab-Bat may use
   * private windows: nothing in the browser's history or its recently closed tabs.
   */
  titlesPrivate: { default: false },
  /**
   * In a window worked tab by tab, the reading mark follows the tab in front, and the window
   * ending leaves it there (`markOnFront` in `reading-mark.ts`).
   */
  markFollowsFront: { default: false },
} as const satisfies Catalog;

export type LabId = keyof typeof LABS & string;
export const LAB_IDS = Object.keys(LABS) as LabId[];
/** The experiments for dragging in the tree. */
export const DRAG_LAB_IDS = LAB_IDS.filter((id) => id.startsWith('drop'));

/** The value of one experiment: on or off for a switch, one of its options for a choice. */
type ValueOf<L> = L extends { readonly options: readonly (infer O)[] } ? O : boolean;

/** Each experiment's value: its default where the user made no choice. */
export type Labs<C extends Catalog = typeof LABS> = { [K in keyof C & string]: ValueOf<C[K]> };

/** The user's choices as stored: only experiments set by hand. */
export type LabChoices<C extends Catalog = typeof LABS> = Partial<Labs<C>>;

/** The experiments that are a choice, with their options. */
export type ChoiceLabId<C extends Catalog = typeof LABS> = {
  [K in keyof C & string]: C[K] extends ChoiceLab ? K : never;
}[keyof C & string];

/** A text for each option of each choice (the settings name the options). */
export type LabOptionTexts<C extends Catalog = typeof LABS> = {
  [K in ChoiceLabId<C>]: Record<C[K] extends ChoiceLab ? C[K]['options'][number] : never, string>;
};

const isChoice = (lab: Lab): lab is ChoiceLab => 'options' in lab;

/** Whether an experiment is a choice among options (not a switch). */
export function isChoiceLab(id: string, catalog: Catalog = LABS): boolean {
  return Object.hasOwn(catalog, id) && isChoice(catalog[id]!);
}

/** The options of a choice, in order; none for a switch or an unknown experiment. */
export function labOptions(id: string, catalog: Catalog = LABS): readonly string[] {
  if (!Object.hasOwn(catalog, id)) return [];
  const lab = catalog[id]!;
  return isChoice(lab) ? lab.options : [];
}

/** Whether a stored value fits an experiment: yes or no for a switch, a known option for a choice. */
function fits(lab: Lab, value: unknown): boolean {
  return isChoice(lab)
    ? typeof value === 'string' && lab.options.includes(value)
    : typeof value === 'boolean';
}

/**
 * The stored choices, checked: written by this or an older or newer version. Only known
 * experiments with a value that fits them count; an experiment that was dropped, or an
 * option this version does not have, is left out (so it takes its default). The catalog is
 * the experiments of this version (another one only in tests).
 */
export function labChoices<C extends Catalog = typeof LABS>(
  stored: unknown,
  catalog: C = LABS as Catalog as C,
): LabChoices<C> {
  const choices: Record<string, boolean | string> = {};
  if (!isRecord(stored)) return choices as LabChoices<C>;
  for (const [key, value] of Object.entries(stored)) {
    if (!Object.hasOwn(catalog, key)) continue;
    if (fits(catalog[key]!, value)) setOwn(choices, key, value as boolean | string);
  }
  return choices as LabChoices<C>;
}

/** Each experiment's value, from what is stored. */
export function labsOf<C extends Catalog = typeof LABS>(
  stored: unknown,
  catalog: C = LABS as Catalog as C,
): Labs<C> {
  const choices: Record<string, boolean | string | undefined> = labChoices(stored, catalog);
  return Object.fromEntries(
    Object.entries(catalog).map(([id, lab]) => [id, own(choices, id) ?? lab.default]),
  ) as Labs<C>;
}

/**
 * The choices with one experiment set; kept even where it is the default. A value that does
 * not fit the experiment changes nothing.
 */
export function withLab<C extends Catalog = typeof LABS>(
  stored: unknown,
  id: keyof C & string,
  value: boolean | string,
  catalog: C = LABS as Catalog as C,
): LabChoices<C> {
  const choices = labChoices(stored, catalog);
  if (!Object.hasOwn(catalog, id) || !fits(catalog[id]!, value)) return choices;
  return { ...choices, [id]: value };
}

/**
 * Whether an experiment starts switched on ("On at first" in the settings): a switch whose
 * default is on, or a choice whose default is not its first option.
 */
export function startsOn(id: string, catalog: Catalog = LABS): boolean {
  if (!Object.hasOwn(catalog, id)) return false;
  const lab = catalog[id]!;
  return isChoice(lab) ? lab.default !== lab.options[0] : lab.default;
}
