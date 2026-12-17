import { defineMessages } from '../define';

/** The search in the settings (the synonyms it knows: ../settings-synonyms.ts). */
export default defineMessages({
  en: {
    label: 'Search the settings',
    placeholder: 'Search the settings',
    clear: 'Clear the search (Esc)',
    results: 'Matching settings',
    count: (count: number) => (count === 1 ? '1 match' : `${count} matches`),
    none: 'No matches. Try another or a shorter word.',
  },
  de: {
    label: 'Einstellungen durchsuchen',
    placeholder: 'Einstellung suchen',
    clear: 'Suche leeren (Esc)',
    results: 'Passende Einstellungen',
    count: (count: number) => `${count} Treffer`,
    none: 'Keine Treffer. Versuch es mit einem anderen oder kürzeren Wort.',
  },
});
