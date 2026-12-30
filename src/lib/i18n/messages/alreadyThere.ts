import { defineMessages } from '../define';

/**
 * A tab that comes into a window and is there already: the notice in the tree after a move or
 * copy, and the question before one from the popup or the browser's menu on a link.
 */
export default defineMessages({
  en: {
    // The notice in the tree
    twice: (title: string, window: string, times: number) =>
      `“${title}” is now ${times > 2 ? `${times} times` : 'twice'} in “${window}”.`,
    /** Of a window kept private: neither it nor the tab is named. */
    twiceHere: (times: number) =>
      `The tab is now ${times > 2 ? `${times} times` : 'twice'} in the window.`,
    several: (twice: number, came: number, window: string) =>
      `${twice} of ${came} tabs are already in “${window}”.`,
    severalHere: (twice: number, came: number) =>
      `${twice} of ${came} tabs are already in the window.`,
    differ: 'The addresses differ after the #:',
    keepOlder: (count: number): string =>
      count === 1 ? 'Keep only the older one' : 'Keep only the older ones',
    // What became of "Keep only the older one"
    olderKept: (count: number): string =>
      count === 1 ? 'Kept only the older one.' : 'Kept only the older ones.',
    bothNotes: (count: number) =>
      count === 1
        ? 'Both tabs stay, because each has its own note.'
        : `${count} tabs are still there twice, because each has its own note.`,
    bothAsked: 'Both tabs stay, because the page asked before closing.',
    bothChanged: 'Both tabs stay, because one of them has changed meanwhile.',
    olderGone: 'The tab there is gone. Nothing was moved.',
    // The question
    title: (window: string) => `Already in “${window}”`,
    saved: (title: string, at: number, of: number) =>
      `“${title}” is saved there, as number ${at} of ${of}.`,
    open: (title: string, at: number, of: number) =>
      `“${title}” is open there, as number ${at} of ${of}.`,
    severalThere: (twice: number, tabs: number) =>
      `${twice} of ${tabs} tabs ${twice === 1 ? 'is' : 'are'} already there.`,
    here: (url: string) => `Here: ${url}`,
    there: (url: string) => `There: ${url}`,
    moveAnyway: 'Move anyway',
    allAnyway: 'Move all anyway',
    addAnyway: 'Add anyway',
    closeThis: 'Close this tab, keep the one there',
    closeThese: (count: number) =>
      count === 1 ? 'Close that one, keep the one there' : `Close these ${count}, keep those there`,
    // Settings
    option: 'Say when a tab is already in the target window',
    optionHint:
      'When you move or copy tabs, or add a link or page, Tab-Bat looks for the same address in the target window. In the Tab-Bat window it does what you asked and then offers to keep only the older tab. The quick list at the toolbar icon and the right-click menu ask first. What follows the # does not count.',
  },
  de: {
    twice: (title: string, window: string, times: number) =>
      `„${title}“ ist jetzt ${times > 2 ? `${times}-mal` : 'zweimal'} in „${window}“.`,
    twiceHere: (times: number) =>
      `Der Tab ist jetzt ${times > 2 ? `${times}-mal` : 'zweimal'} im Fenster.`,
    several: (twice: number, came: number, window: string) =>
      `${twice} von ${came} Tabs sind schon in „${window}“.`,
    severalHere: (twice: number, came: number) =>
      `${twice} von ${came} Tabs sind schon im Fenster.`,
    differ: 'Die Adressen unterscheiden sich hinter dem #:',
    keepOlder: (count: number) =>
      count === 1 ? 'Nur den älteren behalten' : 'Nur ältere behalten',
    olderKept: (count: number) =>
      count === 1 ? 'Nur der ältere ist geblieben.' : 'Nur die älteren sind geblieben.',
    bothNotes: (count: number) =>
      count === 1
        ? 'Beide Tabs bleiben, weil jeder eine eigene Notiz hat.'
        : `${count} Tabs gibt es dort weiter zweimal, weil jeder eine eigene Notiz hat.`,
    bothAsked: 'Beide Tabs bleiben, weil die Seite vor dem Schließen nachgefragt hat.',
    bothChanged: 'Beide Tabs bleiben, weil sich einer inzwischen geändert hat.',
    olderGone: 'Den Tab dort gibt es nicht mehr. Es wurde nichts verschoben.',
    title: (window: string) => `Schon in „${window}“`,
    saved: (title: string, at: number, of: number) =>
      `„${title}“ ist dort gespeichert, als Nummer ${at} von ${of}.`,
    open: (title: string, at: number, of: number) =>
      `„${title}“ ist dort offen, als Nummer ${at} von ${of}.`,
    severalThere: (twice: number, tabs: number) =>
      `${twice} von ${tabs} Tabs ${twice === 1 ? 'ist' : 'sind'} schon dort.`,
    here: (url: string) => `Hier: ${url}`,
    there: (url: string) => `Dort: ${url}`,
    moveAnyway: 'Trotzdem verschieben',
    allAnyway: 'Trotzdem alle verschieben',
    addAnyway: 'Trotzdem hinzufügen',
    closeThis: 'Diesen schließen, den dort behalten',
    closeThese: (count: number) =>
      count === 1
        ? 'Den einen schließen, den dort behalten'
        : `Diese ${count} schließen, die dort behalten`,
    option: 'Sagen, wenn ein Tab schon im Zielfenster ist',
    optionHint:
      'Verschiebst oder kopierst du Tabs oder fügst einen Link oder eine Seite hinzu, sucht Tab-Bat dieselbe Adresse im Zielfenster. Im Tab-Bat-Fenster macht es, was du wolltest, und bietet danach an, nur den älteren Tab zu behalten. Die Schnellwahl am Symbol in der Symbolleiste und das Rechtsklick-Menü fragen vorher. Was hinter dem # steht, zählt nicht.',
  },
});
