import type { MilestoneNews, NewsEntry } from '../../news';
import { defineMessages } from '../define';

/**
 * A sample milestone's news, for "Include sample news" (decision 0021): made up, titled
 * "Sample: …", and kept here rather than with the real news, so that neither the release nor
 * the check that every milestone has its news sees them.
 */
const news = (...entries: NewsEntry[]): MilestoneNews => entries;

/**
 * The hidden developer menu on the settings page (decision 0021): not in the help, but in
 * every language like everything else.
 */
export default defineMessages({
  en: {
    page: 'Developer',
    intro:
      'Tools for testing Tab-Bat: they trigger what otherwise needs a real update, a failing storage location or days of waiting. Shown on this device until you hide it here.',
    clicksLeft: (n: number) =>
      n === 1 ? 'One more click to the developer menu.' : `${n} more clicks to the developer menu.`,
    opened: 'The developer menu is open: “Developer” in the navigation.',
    already: 'The developer menu is open already.',
    hide: 'Hide the developer menu',
    hideHint: 'Seven clicks on the version number bring it back.',
    devBuild: 'A test build always shows it.',

    newsHeading: 'What is new',
    newsIntro:
      'Shows the line at the top of the tree as after an update, for the versions picked here. “Show what is new” in the help only lists the news.',
    newsFrom: 'Updated from',
    newsTo: 'To',
    newsShow: 'Show as after this update',
    newsForget: 'Forget that it was seen',
    newsForgetHint:
      'The next view of the tree shows this version’s news again, as after the update to it.',
    newsBadRange: 'Pick a “To” later than “Updated from”.',
    newsWaiting: (from: string, to: string) => `Waiting for the tree: ${from} to ${to}.`,
    newsNothingWaiting: 'Nothing waits to be shown.',
    newsSet: 'Set: the line shows in the Tab-Bat window.',
    newsClear: 'Clear what waits',
    newsSamples: 'Include sample news',
    newsSamplesHint:
      'Adds two made-up versions, 0.98 and 0.99, to the line and to the help’s list on this device, to see several versions together. Hiding the developer menu switches them off.',
    sampleNews: {
      '0.98': news(
        {
          title: 'Sample: a first made-up feature',
          text: 'A sample of the developer menu, not a real feature: it shows how a piece of news looks in the list.',
          help: 'controls',
        },
        {
          title: 'Sample: a second one',
          text: 'Another sample without a part of the help.',
        },
      ),
      '0.99': news(
        {
          title: 'Sample: a longer title, to see how the line wraps',
          text: 'A sample of the developer menu with a longer text, to see how the list wraps it in a narrow window and in the side panel.',
          help: 'search',
        },
        {
          title: 'Sample: lists',
          text: 'A sample that links to the part of the help about lists.',
          help: 'lists',
        },
        {
          title: 'Sample: only in Firefox',
          text: 'A sample shown only in Firefox.',
          only: 'firefox',
        },
      ),
    },

    setupHeading: 'Setup and hints',
    hintsAgain: 'Show the hints once more',
    hintsDone: 'The hints and offers that come once on this device come again.',

    syncHeading: 'Sync',
    syncStarted: 'A round has started.',
    placeNames: { local: 'Folder', webdav: 'WebDAV', server: 'Tab-Bat server' },
    placeColumn: 'Storage location',
    lastSync: 'Last synced',
    lastBackup: 'Last backup',
    failedAt: 'Last problem',
    problem: 'Message',
    liveRefused: 'The live connection was refused several times.',
    never: '–',
    noPlaces: 'No storage location is set up on this device.',
    failOnce: 'Make it fail once',
    failHint:
      'The next round takes this storage location as unreachable, before anything is read or written there; the others go on. Its status then shows the message as for a real problem.',
    failStarted: (place: string) => `A round with “${place}” failing has started.`,

    backupsHeading: 'Backups',
    backupNow: 'Make the automatic backup now',
    updateBackup: 'Make the backup before an update',
    backupStored: (count: number) =>
      count === 1 ? 'Stored. 1 backup is kept.' : `Stored. ${count} backups are kept.`,
    backupNothing: 'Nothing to back up: the tree is empty.',

    insideHeading: 'Look inside',
    insideCount: 'Count',
    insideNote: 'The private windows are left out.',
    listColumn: 'List',
    windows: 'Windows',
    tabs: 'Tabs',
    entries: 'Entries',
    privateMark: '(private)',
    partColumn: 'Part of the database',
    records: 'Records',
    size: 'Size',
    logEntries: (n: number) =>
      n === 1 ? 'The diagnostic log holds 1 entry.' : `The diagnostic log holds ${n} entries.`,
    saveLog: 'Save the diagnostic log',

    bigHeading: 'Big trees',
    bigIntro:
      'Fills a new list with many saved windows and tabs (addresses of example.com), to try the tree with them. It syncs to your storage locations like any list: remove it when you are done.',
    bigFill: (windows: number, tabs: number) =>
      `Fill a test list: ${windows.toLocaleString('en-US')} windows, ${(windows * tabs).toLocaleString('en-US')} tabs …`,
    bigFillTitle: 'Fill a test list?',
    bigFillText:
      'A new list with saved windows and tabs comes into the tree, and goes to your storage locations and other devices like any list.',
    bigFillAction: 'Fill',
    bigTreeName: 'Test: many tabs',
    bigTreeThere: 'There is a test list already: remove it first.',
    bigTreeFailed: 'The test list could not be filled.',
    bigFilled: 'The test list is in the tree.',
    bigRemove: 'Remove the test list …',
    bigRemoveTitle: 'Remove the test list?',
    bigRemoveText:
      'It is deleted like any list, after a backup, also on your other devices. Nothing else changes.',
    bigRemoveAction: 'Remove',
    bigRemoved: 'The test list is removed.',

    labsNone: 'There are no experiments right now.',
  },
  de: {
    page: 'Entwickler',
    intro:
      'Werkzeuge zum Testen von Tab-Bat: Damit löst du aus, was sonst ein echtes Update, einen fehlschlagenden Speicherort oder Tage des Wartens braucht. Auf diesem Gerät zu sehen, bis du es hier ausblendest.',
    clicksLeft: (n: number) =>
      n === 1
        ? 'Noch ein Klick bis zum Entwicklermenü.'
        : `Noch ${n} Klicks bis zum Entwicklermenü.`,
    opened: 'Das Entwicklermenü ist offen: „Entwickler“ in der Navigation.',
    already: 'Das Entwicklermenü ist schon offen.',
    hide: 'Entwicklermenü ausblenden',
    hideHint: 'Sieben Klicks auf die Versionsnummer holen es zurück.',
    devBuild: 'Ein Test-Build zeigt es immer.',

    newsHeading: 'Neuigkeiten',
    newsIntro:
      'Zeigt die Zeile oben im Baum wie nach einem Update, für die hier gewählten Versionen. „Zeigen, was neu ist“ in der Hilfe listet die Neuigkeiten nur auf.',
    newsFrom: 'Aktualisiert von',
    newsTo: 'Auf',
    newsShow: 'Wie nach diesem Update zeigen',
    newsForget: 'Vergessen, dass es gesehen wurde',
    newsForgetHint:
      'Die nächste Ansicht des Baums zeigt die Neuigkeiten dieser Version wieder, wie nach dem Update auf sie.',
    newsBadRange: 'Wähle bei „Auf“ eine spätere Version als bei „Aktualisiert von“.',
    newsWaiting: (from: string, to: string) => `Wartet auf den Baum: ${from} bis ${to}.`,
    newsNothingWaiting: 'Nichts wartet darauf, gezeigt zu werden.',
    newsSet: 'Gesetzt: Die Zeile erscheint im Tab-Bat-Fenster.',
    newsClear: 'Wartendes löschen',
    newsSamples: 'Beispiel-Neuigkeiten einschließen',
    newsSamplesHint:
      'Fügt der Zeile und der Liste in der Hilfe auf diesem Gerät zwei erfundene Versionen hinzu, 0.98 und 0.99, um mehrere Versionen zusammen zu sehen. Das Ausblenden des Entwicklermenüs schaltet sie aus.',
    sampleNews: {
      '0.98': news(
        {
          title: 'Beispiel: eine erste erfundene Funktion',
          text: 'Ein Beispiel des Entwicklermenüs, keine echte Funktion: Es zeigt, wie eine Neuigkeit in der Liste aussieht.',
          help: 'controls',
        },
        {
          title: 'Beispiel: eine zweite',
          text: 'Noch ein Beispiel, ohne Teil der Hilfe.',
        },
      ),
      '0.99': news(
        {
          title: 'Beispiel: ein längerer Titel, um zu sehen, wie die Zeile umbricht',
          text: 'Ein Beispiel des Entwicklermenüs mit längerem Text, um zu sehen, wie die Liste ihn in einem schmalen Fenster und in der Seitenleiste umbricht.',
          help: 'search',
        },
        {
          title: 'Beispiel: Listen',
          text: 'Ein Beispiel, das auf den Teil der Hilfe über Listen verweist.',
          help: 'lists',
        },
        {
          title: 'Beispiel: nur in Firefox',
          text: 'Ein Beispiel, das nur in Firefox erscheint.',
          only: 'firefox',
        },
      ),
    },

    setupHeading: 'Einrichtung und Hinweise',
    hintsAgain: 'Hinweise noch einmal zeigen',
    hintsDone: 'Die Hinweise und Angebote, die auf diesem Gerät einmal kommen, kommen wieder.',

    syncHeading: 'Abgleich',
    syncStarted: 'Ein Abgleich hat begonnen.',
    placeNames: { local: 'Ordner', webdav: 'WebDAV', server: 'Tab-Bat-Server' },
    placeColumn: 'Speicherort',
    lastSync: 'Zuletzt abgeglichen',
    lastBackup: 'Letztes Backup',
    failedAt: 'Letztes Problem',
    problem: 'Meldung',
    liveRefused: 'Die Live-Verbindung wurde mehrmals abgelehnt.',
    never: '–',
    noPlaces: 'Auf diesem Gerät ist kein Speicherort eingerichtet.',
    failOnce: 'Einmal fehlschlagen lassen',
    failHint:
      'Der nächste Abgleich nimmt diesen Speicherort als nicht erreichbar, bevor dort etwas gelesen oder geschrieben wird; die anderen laufen weiter. Sein Status zeigt dann die Meldung wie bei einem echten Problem.',
    failStarted: (place: string) => `Ein Abgleich, bei dem „${place}“ fehlschlägt, hat begonnen.`,

    backupsHeading: 'Backups',
    backupNow: 'Automatisches Backup jetzt machen',
    updateBackup: 'Backup vor einem Update machen',
    backupStored: (count: number) =>
      count === 1
        ? 'Gespeichert. 1 Backup wird behalten.'
        : `Gespeichert. ${count} Backups werden behalten.`,
    backupNothing: 'Nichts zu sichern: Der Baum ist leer.',

    insideHeading: 'Hineinschauen',
    insideCount: 'Zählen',
    insideNote: 'Die privaten Fenster sind ausgelassen.',
    listColumn: 'Liste',
    windows: 'Fenster',
    tabs: 'Tabs',
    entries: 'Einträge',
    privateMark: '(privat)',
    partColumn: 'Teil der Datenbank',
    records: 'Datensätze',
    size: 'Größe',
    logEntries: (n: number) =>
      n === 1
        ? 'Das Diagnose-Protokoll enthält 1 Eintrag.'
        : `Das Diagnose-Protokoll enthält ${n} Einträge.`,
    saveLog: 'Diagnose-Protokoll speichern',

    bigHeading: 'Große Bäume',
    bigIntro:
      'Füllt eine neue Liste mit vielen gespeicherten Fenstern und Tabs (Adressen von example.com), um den Baum damit auszuprobieren. Sie wird wie jede Liste mit deinen Speicherorten abgeglichen: Entferne sie, wenn du fertig bist.',
    bigFill: (windows: number, tabs: number) =>
      `Testliste füllen: ${windows.toLocaleString('de-DE')} Fenster, ${(windows * tabs).toLocaleString('de-DE')} Tabs …`,
    bigFillTitle: 'Testliste füllen?',
    bigFillText:
      'Eine neue Liste mit gespeicherten Fenstern und Tabs kommt in den Baum und geht wie jede Liste an deine Speicherorte und anderen Geräte.',
    bigFillAction: 'Füllen',
    bigTreeName: 'Test: viele Tabs',
    bigTreeThere: 'Es gibt schon eine Testliste: Entferne sie zuerst.',
    bigTreeFailed: 'Die Testliste konnte nicht gefüllt werden.',
    bigFilled: 'Die Testliste ist im Baum.',
    bigRemove: 'Testliste entfernen …',
    bigRemoveTitle: 'Testliste entfernen?',
    bigRemoveText:
      'Sie wird wie jede Liste gelöscht, nach einem Backup, auch auf deinen anderen Geräten. Sonst ändert sich nichts.',
    bigRemoveAction: 'Entfernen',
    bigRemoved: 'Die Testliste ist entfernt.',

    labsNone: 'Gerade gibt es keine Experimente.',
  },
});
