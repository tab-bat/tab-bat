import { defineMessages } from '../define';

/** Words used in many places. */
export default defineMessages({
  en: {
    appName: 'Tab-Bat',
    windows: (count: number) => (count === 1 ? '1 window' : `${count} windows`),
    tabs: (count: number) => (count === 1 ? '1 tab' : `${count} tabs`),
    close: 'Close',
    copied: 'Copied',
    cancel: 'Cancel',
  },
  de: {
    appName: 'Tab-Bat',
    windows: (count: number) => `${count} Fenster`,
    tabs: (count: number) => (count === 1 ? '1 Tab' : `${count} Tabs`),
    close: 'Schließen',
    copied: 'Kopiert',
    cancel: 'Abbrechen',
  },
});
