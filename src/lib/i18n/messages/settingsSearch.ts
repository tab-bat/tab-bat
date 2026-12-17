import type { SynonymGroup } from '../../settings-search';
import { defineMessages } from '../define';

/** The same shape in every language, each with words of its own. */
const synonyms = (...groups: SynonymGroup[]): readonly SynonymGroup[] => groups;

/**
 * The search in the settings. `synonyms`: single words people type for what the settings
 * call differently; `means` is a piece of a name there (of a section, a setting or a button).
 * A test looks each up on the page, so that none is left behind when a name changes.
 */
export default defineMessages({
  en: {
    label: 'Search the settings',
    placeholder: 'Search the settings',
    clear: 'Clear the search (Esc)',
    results: 'Matching settings',
    count: (count: number) => (count === 1 ? '1 match' : `${count} matches`),
    none: 'No matches. Try another or a shorter word.',
    synonyms: synonyms(
      { typed: ['sync', 'synchronize', 'synchronise', 'cloud'], means: ['storage location'] },
      { typed: ['dark', 'light', 'night', 'theme', 'colours'], means: ['colors'] },
      { typed: ['hotkeys', 'keybindings'], means: ['keyboard shortcuts'] },
      { typed: ['incognito', 'inprivate'], means: ['private'] },
      { typed: ['motion', 'effects', 'transitions'], means: ['animations'] },
      { typed: ['password', 'passphrase'], means: ['encryption'] },
      { typed: ['restore', 'factory'], means: ['reset settings', 'start over'] },
      { typed: ['erase', 'wipe', 'remove'], means: ['delete', 'forget', 'start over'] },
      { typed: ['import', 'transfer', 'migrate'], means: ['take over', 'take along'] },
      { typed: ['experiments', 'beta'], means: ['labs'] },
      { typed: ['startup', 'autostart', 'boot'], means: ['browser starts'] },
      { typed: ['badge', 'counter'], means: ['toolbar icon'] },
      { typed: ['computer', 'machine'], means: ['device'] },
      { typed: ['changelog', 'updates'], means: ['what is new'] },
    ),
  },
  de: {
    label: 'Einstellungen durchsuchen',
    placeholder: 'Einstellung suchen',
    clear: 'Suche leeren (Esc)',
    results: 'Passende Einstellungen',
    count: (count: number) => `${count} Treffer`,
    none: 'Keine Treffer. Versuch es mit einem anderen oder kürzeren Wort.',
    synonyms: synonyms(
      {
        typed: ['sync', 'synchronisieren', 'synchronisierung', 'cloud'],
        means: ['speicherort', 'abgleich', 'abgleichen'],
      },
      { typed: ['dark', 'dunkel', 'hell', 'nachtmodus', 'theme', 'design'], means: ['farben'] },
      { typed: ['shortcuts', 'hotkeys', 'tastenkombination', 'tastatur'], means: ['tastenkürzel'] },
      { typed: ['inkognito', 'incognito'], means: ['privat'] },
      { typed: ['bewegung', 'effekte', 'übergänge'], means: ['animationen'] },
      { typed: ['passwort', 'kennwort', 'passphrase'], means: ['verschlüsselung'] },
      {
        typed: ['werkseinstellungen', 'reset'],
        means: ['einstellungen zurücksetzen', 'neu anfangen'],
      },
      { typed: ['entfernen'], means: ['löschen', 'vergessen', 'neu anfangen'] },
      { typed: ['import', 'umzug', 'übertragen'], means: ['übernehmen', 'mitnehmen'] },
      { typed: ['experimente', 'labs', 'beta'], means: ['labor'] },
      { typed: ['autostart', 'hochfahren'], means: ['start des browsers'] },
      { typed: ['badge', 'zähler'], means: ['symbolleiste'] },
      { typed: ['computer', 'rechner'], means: ['gerät'] },
      { typed: ['sicherung', 'sicherungskopie'], means: ['backup'] },
      { typed: ['changelog', 'updates'], means: ['neuigkeiten'] },
    ),
  },
});
