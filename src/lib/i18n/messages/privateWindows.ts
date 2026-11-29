import { defineMessages } from '../define';

/** The section of private windows. */
export default defineMessages({
  en: {
    adopt: 'Keep as saved window',
    adoptAll: 'Keep all',
    closeAll: 'Close all',
    closedNotice: (tabs: number) =>
      `A private window with ${tabs === 1 ? '1 tab' : `${tabs} tabs`} was closed.`,
    closedFromNotice: (title: string) => `The private window of “${title}” was closed.`,
    update: 'Update the entry',
  },
  de: {
    adopt: 'Als gespeichertes Fenster übernehmen',
    adoptAll: 'Alle übernehmen',
    closeAll: 'Alle schließen',
    closedNotice: (tabs: number) =>
      `Ein privates Fenster mit ${tabs === 1 ? '1 Tab' : `${tabs} Tabs`} wurde geschlossen.`,
    closedFromNotice: (title: string) => `Das private Fenster von „${title}“ wurde geschlossen.`,
    update: 'Eintrag aktualisieren',
  },
});
