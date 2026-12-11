import { defineMessages } from '../define';

/** "a, b or c" from the parts that are there. */
function orList(parts: string[], or: string): string {
  const shown = parts.filter(Boolean);
  if (shown.length < 2) return shown.join('');
  return `${shown.slice(0, -1).join(', ')} ${or} ${shown.at(-1)}`;
}

/** The setup in five steps. */
export default defineMessages({
  en: {
    title: 'Set up Tab-Bat',
    step: (index: number, count: number) => `Step ${index} of ${count}`,
    skip: 'Skip setup',
    back: 'Back',
    next: 'Next',
    done: 'Done',
    introTitle: 'How Tab-Bat works',
    introText:
      'Tab-Bat shows your windows and tabs as a tree. It keeps the windows you close: named ones for good, the others in the archive for a while. Every entry is in one of three states:',
    introOpen:
      'Open in the browser. Its icon is in color, and an open window has a lightly colored background.',
    introSaved: 'Closed but kept, in gray. A click or double-click (step 3) opens it again.',
    introArchive: 'Unnamed windows you close go to the archive at the end of the tree.',
    introMore: 'More under ? at the top.',
    placeTitle: 'Where should Tab-Bat be?',
    placeWindow: 'In its own window',
    placeWindowHint: 'It opens when the browser starts, next to your browser windows.',
    placePanel: 'In the side panel',
    placeSidebar: 'In the sidebar',
    placePanelHow: (quickList: boolean, key: string, firefox: boolean): string =>
      `It opens when you ask: ${orList(
        [
          quickList ? 'from the quick list at the toolbar icon' : '',
          `with ${key || 'a shortcut'}`,
          firefox ? 'from Firefox’s sidebar menu' : 'from Chrome’s side panel menu',
        ],
        'or',
      )}.${firefox ? '' : ' Chrome never opens it when the browser starts.'}`,
    placePanelWindow: 'Tab-Bat’s own window then no longer opens when the browser starts.',
    autostart: 'Open Tab-Bat when the browser starts',
    behaveTitle: 'How Tab-Bat behaves',
    clickLegend: 'Opening a tab from the tree',
    clickDouble: 'Double-click',
    clickDoubleHint: 'A click selects, a double-click opens. Like files in a file manager.',
    clickSingle: 'Single click',
    clickSingleHint: 'A click opens, like a link. Select with Ctrl or Shift.',
    stripTitle: 'The tab strip',
    dragLegend: 'When you drag a tab in the tab strip, its child tabs',
    dragAlong: 'come along',
    dragAlongHint: 'They follow it and stay below it in the tree.',
    dragStay: 'stay where they are',
    dragStayHint: 'As the browser does it. In the tree they take its place.',
    endTitle: 'Ready',
    endText: 'Everything can be changed later in the settings.',
    importTitle: 'Coming from Tabs Outliner?',
    importText: 'Export your list there (Export to file) and import it here.',
    importButton: 'Import a file …',
    privateTitle: 'Private windows',
    privateAllowed:
      'Tab-Bat shows them at the end of the tree. It saves something of them only if you keep a window in a list, set a private list to open its windows privately, or add a link or page from one after Tab-Bat asks.',
    privateNotAllowed:
      'Tab-Bat does not see them yet. To show them in the tree, allow Tab-Bat in private windows in the browser’s extension details. It saves something of them only if you keep a window in a list or add a link or page from one after Tab-Bat asks.',
    backupTitle: 'Several devices, or a backup outside the browser?',
    backupText: (folder: boolean) =>
      `Set up a storage location: ${folder ? 'a folder, WebDAV' : 'WebDAV'} or a Tab-Bat server.`,
    backupButton: 'Open the storage location settings',
    containersTitle: 'Tabs in containers',
    containersText:
      'Saved tabs open in their container only if you turn this on. Firefox then asks for permission to do so.',
    containersButton: 'Open the setting',
  },
  de: {
    title: 'Tab-Bat einrichten',
    step: (index: number, count: number) => `Schritt ${index} von ${count}`,
    skip: 'Einrichtung überspringen',
    back: 'Zurück',
    next: 'Weiter',
    done: 'Fertig',
    introTitle: 'So funktioniert Tab-Bat',
    introText:
      'Tab-Bat zeigt deine Fenster und Tabs als Baum. Geschlossene Fenster hebt es auf: benannte dauerhaft, die anderen eine Zeit lang im Archiv. Jeder Eintrag ist in einem von drei Zuständen:',
    introOpen:
      'Im Browser geöffnet. Das Symbol ist farbig, und ein offenes Fenster ist leicht farbig hinterlegt.',
    introSaved:
      'Geschlossen, aber behalten, in Grau. Ein Klick oder Doppelklick (Schritt 3) öffnet es wieder.',
    introArchive: 'Fenster ohne Namen, die du schließt, kommen ins Archiv am Ende des Baums.',
    introMore: 'Mehr dazu unter ? oben.',
    placeTitle: 'Wo soll Tab-Bat sein?',
    placeWindow: 'In einem eigenen Fenster',
    placeWindowHint: 'Es öffnet sich beim Start des Browsers, neben deinen Browserfenstern.',
    placePanel: 'In der Seitenleiste',
    placeSidebar: 'In der Seitenleiste',
    placePanelHow: (quickList: boolean, key: string, firefox: boolean): string =>
      `Sie öffnet sich, wenn du willst: ${orList(
        [
          quickList ? 'aus der Schnellwahl am Symbol in der Symbolleiste' : '',
          `mit ${key || 'einem Tastenkürzel'}`,
          firefox
            ? 'über das Seitenleisten-Menü von Firefox'
            : 'über das Seitenleisten-Menü von Chrome',
        ],
        'oder',
      )}.${firefox ? '' : ' Chrome öffnet sie nie beim Start des Browsers.'}`,
    placePanelWindow:
      'Das eigene Fenster von Tab-Bat öffnet sich dann nicht mehr beim Start des Browsers.',
    autostart: 'Tab-Bat beim Start des Browsers öffnen',
    behaveTitle: 'Wie Tab-Bat sich verhält',
    clickLegend: 'Einen Tab aus dem Baum öffnen',
    clickDouble: 'Doppelklick',
    clickDoubleHint:
      'Ein Klick wählt aus, ein Doppelklick öffnet. Wie bei Dateien im Dateimanager.',
    clickSingle: 'Einfachklick',
    clickSingleHint: 'Ein Klick öffnet, wie bei einem Link. Auswählen mit Strg oder Umschalt.',
    stripTitle: 'Die Tab-Leiste',
    dragLegend: 'Ziehst du einen Tab in der Tab-Leiste, sollen seine Unter-Tabs',
    dragAlong: 'mitkommen',
    dragAlongHint: 'Sie folgen ihm und bleiben im Baum unter ihm.',
    dragStay: 'bleiben, wo sie sind',
    dragStayHint: 'Wie der Browser es macht. Im Baum rücken sie an seinen Platz.',
    endTitle: 'Fertig',
    endText: 'Alles lässt sich später in den Einstellungen ändern.',
    importTitle: 'Kommst du von Tabs Outliner?',
    importText: 'Exportiere dort deine Liste (Export to file) und importiere sie hier.',
    importButton: 'Datei importieren …',
    privateTitle: 'Private Fenster',
    privateAllowed:
      'Tab-Bat zeigt sie am Ende des Baums. Gespeichert wird davon nur etwas, wenn du ein Fenster in eine Liste übernimmst, eine private Liste ihre Fenster privat öffnen lässt oder nach der Nachfrage von Tab-Bat einen Link oder eine Seite daraus hinzufügst.',
    privateNotAllowed:
      'Tab-Bat sieht sie noch nicht. Damit sie im Baum stehen, erlaube Tab-Bat in den Details der Erweiterung im Browser, in privaten Fenstern zu laufen. Gespeichert wird davon nur etwas, wenn du ein Fenster in eine Liste übernimmst oder nach der Nachfrage von Tab-Bat einen Link oder eine Seite daraus hinzufügst.',
    backupTitle: 'Mehrere Geräte oder ein Backup außerhalb des Browsers?',
    backupText: (folder: boolean) =>
      `Richte einen Speicherort ein: ${folder ? 'einen Ordner, WebDAV' : 'WebDAV'} oder einen Tab-Bat-Server.`,
    backupButton: 'Zu den Einstellungen für den Speicherort',
    containersTitle: 'Tabs in Tab-Umgebungen',
    containersText:
      'Gespeicherte Tabs öffnen sich nur dann in ihrer Tab-Umgebung, wenn du das einschaltest. Firefox fragt dann nach der Berechtigung dafür.',
    containersButton: 'Zur Einstellung',
  },
});
