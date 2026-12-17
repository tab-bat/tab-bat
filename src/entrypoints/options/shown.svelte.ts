import { getContext, setContext, untrack } from 'svelte';

const KEY = Symbol('shown');
const isShown = () => getContext<(() => boolean) | undefined>(KEY) ?? (() => true);

/** A section says whether its content is shown, not only in the page for the search. */
export function provideShown(shown: () => boolean): void {
  const around = isShown();
  setContext(KEY, () => around() && shown());
}

/**
 * Runs once the section around is open, and takes back what `run` returns when it is shut. A
 * search across the settings puts the content of every section in the page, hidden: whatever
 * asks the network or the background, reads a key or loads much belongs in here, so that typing
 * a word does none of it.
 */
export function whenShown(run: () => void | (() => void)): void {
  const shown = isShown();
  $effect(() => (shown() ? untrack(run) : undefined));
}
