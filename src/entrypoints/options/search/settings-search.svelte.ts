import { getContext, setContext } from 'svelte';
import { stepMatch } from '@/lib/help-search';
import { settingsSynonyms } from '@/lib/i18n/settings-synonyms';
import { findSettings } from '@/lib/settings-search';
import { readSettings, type PageSetting } from './read-settings';

/**
 * The search in the settings: what is typed (kept only here, never stored or logged), what it
 * finds and which match is marked. The pages draw it: the field above the navigation, the
 * matches in place of the pages; a section has its content in the page while it runs.
 */
export class SettingsSearch {
  query = $state('');
  readonly searching = $derived(this.query.trim() !== '');
  /** The settings as the pages show them; undefined until read. */
  #settings = $state.raw<PageSetting[] | undefined>();
  readonly matches = $derived(
    findSettings(this.#settings ?? [], this.query, settingsSynonyms().groups).map((match) => ({
      ...match,
      setting: this.#settings![match.index]!,
    })),
  );
  /** Read and searched: only then "no matches" is true. */
  readonly ready = $derived(this.searching && this.#settings !== undefined);
  /** The match the arrow keys went to, by name, as the page may be read again meanwhile. */
  #marked = $state.raw<Pick<PageSetting, 'element' | 'label'> | undefined>();
  readonly current = $derived(
    Math.max(
      0,
      this.matches.findIndex(
        ({ setting }) =>
          setting.element === this.#marked?.element && setting.label === this.#marked.label,
      ),
    ),
  );
  /** How each section opens, by its id. */
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- only called, never drawn
  readonly #sections = new Map<string, () => void>();

  type(query: string): void {
    this.query = query;
    this.#marked = undefined;
    if (!this.searching) this.#settings = undefined;
  }

  read(root: ParentNode): void {
    this.#settings = readSettings(root);
  }

  step(by: 1 | -1): void {
    this.mark(stepMatch(this.current, this.matches.length, by) ?? 0);
  }

  mark(index: number): void {
    this.#marked = this.matches[index]?.setting;
  }

  /** A section says how it opens; the result takes that back. */
  addSection(id: string, open: () => void): () => void {
    this.#sections.set(id, open);
    return () => this.#sections.delete(id);
  }

  /** Opens the sections a setting is in (itself too), and the folded parts around it. */
  open({ sections, element }: PageSetting): void {
    for (const id of [...sections, element.id]) this.#sections.get(id)?.();
    for (
      let part = element.closest('details');
      part;
      part = part.parentElement?.closest('details') ?? null
    ) {
      part.open = true;
    }
  }
}

const KEY = Symbol('settings-search');

export function provideSearch(): SettingsSearch {
  return setContext(KEY, new SettingsSearch());
}

/** Undefined outside the settings page (a test of one part). */
export const searchOf = (): SettingsSearch | undefined =>
  getContext<SettingsSearch | undefined>(KEY);
