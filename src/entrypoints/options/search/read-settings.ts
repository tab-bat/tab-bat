import type { SettingTexts } from '@/lib/settings-search';
import { PAGES, type Page } from '../pages';

/**
 * The sections and settings as the pages show them now, for the search: read from the page
 * itself, so that there is no second list of texts to keep in step, and nothing is found that
 * is not there (another browser's, one switched off, one that needs a storage location). While
 * somebody searches, every section has its content in the page, hidden (`Section.svelte`).
 *
 * The page's own building blocks say what is what (settings.css): a section, a `fieldset` (one
 * setting with its options), a `label` with its control, a button, a folded part, a heading.
 * Two attributes say the rest:
 *
 *   data-no-search      the user's own things (names of lists and devices, addresses, a folder)
 *                       and what comes and goes: never in the search
 *   data-search-names   on a control: names to find it by, one per line: one without a text of
 *                       its own, or a button, for what shows only after a click on it
 */
export interface PageSetting extends SettingTexts {
  page: Page;
  /** The ids of the sections it is in, from the outside in. */
  sections: string[];
  /** The section, the setting or the button itself. */
  element: HTMLElement;
}

const CONTROL = 'input, select, textarea';
/** Left out of the texts: what is no name and no hint (a link names another place). */
const NO_TEXT = `[data-no-search], [role="status"], .caption, .changed, code, a, ${CONTROL}, button`;
const HINT = '.hint:not(.default, [data-no-search], [data-no-search] *)';

const tidy = (text: string) => text.replaceAll(/\s+/g, ' ').trim().normalize('NFC');

/** The text of an element without the parts that match. */
function textOf(element: Element, without = NO_TEXT): string {
  let text = '';
  const collect = (node: Node) => {
    if (node instanceof Text) text += node.data;
    else if (node instanceof Element && !node.matches(without)) node.childNodes.forEach(collect);
  };
  element.childNodes.forEach(collect);
  return tidy(text);
}

const nameOf = (element: Element) => textOf(element, `${NO_TEXT}, .hint, .control`);
const hintsOf = (element: Element) =>
  [...element.querySelectorAll(HINT)].map((hint) => textOf(hint)).filter(Boolean);
const optionsOf = (element: Element) =>
  [...element.querySelectorAll('select:not([data-no-search]) option')].map((option) =>
    textOf(option),
  );

/** Where the walk through a page is. */
interface At {
  page: Page;
  place: readonly string[];
  sections: string[];
  /** What a hint here belongs to: the section, or the setting with several options. */
  owner: PageSetting & { details: string[] };
}

export function readSettings(root: ParentNode): PageSetting[] {
  const found: PageSetting[] = [];

  const add = (at: Omit<At, 'owner'>, label: string, element: HTMLElement, details: string[]) => {
    const { page, place, sections } = at;
    const entry = { page, place, sections, label, element, details };
    if (label) found.push(entry);
    return entry;
  };

  const named = (element: HTMLElement, at: At) => {
    const place = element.matches('button') ? [...at.place, textOf(element, '.hint')] : at.place;
    for (const name of (element.dataset.searchNames ?? '').split('\n')) {
      add(
        { ...at, place },
        tidy(name),
        element,
        [...element.querySelectorAll('option')].map((o) => textOf(o)),
      );
    }
  };

  const walkAll = (parent: Element, at: At) => {
    let here = at;
    for (const child of parent.children) {
      if (!(child instanceof HTMLElement)) continue;
      // A heading outside the sections: what follows belongs to it.
      if (child.matches('h3') && at.sections.length === 0) {
        here = { ...at, owner: add(at, textOf(child), child, []) };
      } else {
        walk(child, here);
      }
    }
  };

  const walk = (element: HTMLElement, at: At) => {
    const is = (selector: string) => element.matches(selector);
    if (is('[data-no-search]')) {
      element
        .querySelectorAll<HTMLElement>('[data-search-names]')
        .forEach((control) => named(control, at));
    } else if (is('[role="status"], .message, .section-end, .copy-text, dialog')) {
      // Said and gone again, or the same at every section.
    } else if (is('section')) {
      const title = textOf(element.querySelector('.title-text') ?? element);
      const owner = add(at, title, element, []);
      const body = element.querySelector(':scope > .body');
      const sections = [...at.sections, element.id];
      if (body) walkAll(body, { ...at, place: [...at.place, title], sections, owner });
    } else if (is('fieldset, [role="group"][aria-label]')) {
      const legend = element.querySelector(':scope > legend');
      const label = legend ? textOf(legend) : tidy(element.getAttribute('aria-label') ?? '');
      // Named like its section (Docking, its only setting): one entry, the section's.
      const owner = label === at.owner.label ? at.owner : add(at, label, element, []);
      walkAll(element, { ...at, owner });
    } else if (is('label')) {
      const control = element.querySelector(CONTROL);
      const details = [...optionsOf(element), ...hintsOf(element)];
      // One of several options, or a setting of its own.
      if (control?.matches('[type="radio"], .pick')) {
        at.owner.details.push(nameOf(element), ...details);
      } else if (control) add(at, nameOf(element), element, details);
    } else if (is('button')) {
      if (!is('.link')) add(at, textOf(element, '.hint'), element, []);
    } else if (is('details')) {
      const summary = element.querySelector<HTMLElement>(':scope > summary');
      const label = summary ? textOf(summary) : '';
      const owner = summary ? add(at, label, summary, []) : at.owner;
      walkAll(element, { ...at, place: [...at.place, label], owner });
    } else if (is('p, tr')) {
      // The cells of a row (a key and what it does) stand apart.
      const parts = is('tr')
        ? element.querySelectorAll(':scope > :not([data-no-search])')
        : [element];
      const text = [...parts]
        .map((part) => textOf(part))
        .filter(Boolean)
        .join(' · ');
      if (text) at.owner.details.push(text);
      walkAll(element, at);
    } else if (!is('summary, legend, h2')) {
      walkAll(element, at);
    }
  };

  for (const element of root.querySelectorAll<HTMLElement>('[data-page]')) {
    const page = PAGES.find((candidate) => candidate === element.dataset.page);
    const heading = element.querySelector<HTMLElement>(':scope > .page-title');
    if (!page || !heading) continue;
    const label = textOf(heading);
    const owner = add({ page, place: [], sections: [] }, label, heading, []);
    walkAll(element, { page, place: [label], sections: [], owner });
  }
  return found;
}

/** Can have the focus; one that only looks switched off (aria-disabled) can, too. */
const FOCUSABLE = ':is(button, input, select, textarea, summary):not(:disabled)';

/**
 * What takes the focus for a setting: its control (of several options the chosen one), else the
 * element around it, which can have the focus until it leaves: the focus is never lost.
 */
export function focusSetting(element: HTMLElement): void {
  const controls = element.matches(FOCUSABLE)
    ? [element]
    : [...element.querySelectorAll<HTMLElement>(FOCUSABLE)];
  const control =
    controls.find((option) => option.matches('[type="radio"]:checked')) ?? controls[0];
  control?.focus({ preventScroll: true });
  if (!control || document.activeElement !== control) {
    // Switched off now: a control cannot have the focus then, what is around it can.
    const around = element.closest<HTMLElement>(`:not(button, ${CONTROL})`) ?? element;
    around.tabIndex = -1;
    around.addEventListener('blur', () => around.removeAttribute('tabindex'), { once: true });
    around.focus({ preventScroll: true });
  }
  element.scrollIntoView?.({ block: element.matches('section, h2') ? 'start' : 'center' });
}
