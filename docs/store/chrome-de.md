# Chrome Web Store, German

The listing in German. The privacy practices tab is filled in once, in English: [chrome-en.md](chrome-en.md#privacy-practices). Which form field each block goes into: [README](README.md).

## Store listing

### Name

Taken from the package (`extName` in `public/_locales/de/messages.json`):

```text
Tab-Bat
```

### Summary

The Chrome Web Store takes the summary from the package: `extDescription` in `public/_locales/de/messages.json`, today "Fenster und Tabs als Baum verwalten". To show the longer one below instead, change `extDescription` (at most 132 characters) in a release.

```text
Fenster und Tabs als Baum: geschlossene Fenster behalten, in Listen ordnen, über deinen eigenen Speicherort abgleichen. Open Source.
```

### Description

```text
Tab-Bat zeigt alle deine Browserfenster und ihre Tabs als einen Baum, in einem eigenen Fenster, und hebt geschlossene Fenster auf: benannte dauerhaft, die anderen eine Zeit lang im Archiv.

WAS ES KANN

• Der Baum: Fenster und Tabs, Tabs unter dem Tab, aus dem sie kamen, Notizen, Trenner und Abschnitte, und die Tabgruppen des Browsers.
• Schließen und behalten: Geschlossene Fenster werden aufgehoben, benannte und favorisierte dauerhaft als gespeicherte Fenster, die anderen eine Zeit lang im Archiv. Ein Klick öffnet sie wieder, als Ganzes oder Tab für Tab.
• Arbeitsspeicher und Start: Entlade Tabs, die du gerade nicht brauchst, öffne ein großes gespeichertes Fenster, ohne seine Tabs zu laden, und markiere Fenster oder Abschnitte mit „Beim Start öffnen“, damit sie sich öffnen, wenn der Browser startet.
• Listen: Fenster gehören zu Listen, zum Beispiel „Arbeit“ und „Zuhause“. Jedes Gerät wählt, welche Listen es lädt.
• Private Fenster stehen im Baum, solange sie offen sind, und werden nie gespeichert, außer du übernimmst eines in eine Liste. Eine private Liste hat einen eigenen Schlüssel. (Damit Tab-Bat private Fenster sieht, erlaube es im Inkognito-Modus.)
• Suche im Baum, und aus der Adressleiste mit dem Stichwort „tb“. Wenn du es einschaltest, auch im Text der Seiten, die du lädst (standardmäßig aus; der Text bleibt auf deinem Gerät).
• Auch für große Bäume: Hunderte Fenster und Tausende Tabs bleiben flüssig.
• Favoriten und eine Schnellwahl (Alt+Umschalt+F), Tastenkürzel für fast alles, Rückgängig und Wiederholen.
• Link hinzufügen zu: Rechtsklick auf einen Link in einer Seite bringt ihn in ein Fenster oder eine Tabgruppe, im Hintergrund geöffnet, wo das Fenster offen ist, sonst für später gespeichert.
• Der Baum in der Seitenleiste des Browsers, und Andocken: das Tab-Bat-Fenster am Bildschirmrand, die Browserfenster daneben.
• Abgleich ohne Konto: Ein Speicherort, den du wählst, hält deine Listen außerhalb des Browsers und gleicht sie zwischen deinen Geräten ab, auch zwischen Chrome und Firefox. Das kann ein Ordner sein, den das Programm deiner Cloud abgleicht (OneDrive, Dropbox, Google Drive, Nextcloud, Syncthing …), ein WebDAV-Server oder ein Tab-Bat-Server, den du selbst betreibst. Standardmäßig wird alles auf deinem Gerät verschlüsselt, mit einem Schlüssel, den nur deine Geräte haben.
• Sicherheitsnetz: automatische Backups, Export und Import, auch von Lesezeichen-Dateien und den Exportdateien der am Ende genannten Erweiterung, und auf Wunsch ein Backup in den Download-Ordner.
• Oberfläche auf Deutsch und Englisch; helle, dunkle und kontrastreiche Farben.

DATENSCHUTZ

Ohne Speicherort bleibt alles im Browser; mit einem gehen deine Listen, standardmäßig Ende-zu-Ende-verschlüsselt, nur an den Speicherort, den du eingerichtet hast. Nichts geht an den Entwickler, keine Analyse.

Es gibt kein Konto, keinen Server des Entwicklers, kein Tracking und keine Werbung. Wie der Browser selbst lädt der Baum das Symbol eines Tabs unter Umständen von dessen Website. Was wo gespeichert ist und was ein Speicherort trotzdem sieht: https://tab-bat.com/de/datenschutz/

BERECHTIGUNGEN

Tab-Bat braucht Zugriff auf deine Tabs und Tabgruppen, um sie zu zeigen, und einige Berechtigungen, bei denen der Browser nicht warnt, etwa für den regelmäßigen Abgleich. Was weiter reicht, wird erst erfragt, wenn du die Funktion einschaltest, die es braucht, und beim Ausschalten zurückgegeben: der Zugriff auf die Adresse eines WebDAV- oder Tab-Bat-Servers, wenn du ihn verbindest, der Zugriff auf alle Seiten für die Suche im Text der Seiten, Downloads für das Backup in den Download-Ordner.

OPEN SOURCE

Tab-Bat ist freie Software unter der GNU Affero General Public License (AGPL-3.0-or-later). Quellcode, Fragen und Fehlermeldungen: https://github.com/tab-bat/tab-bat

Tab-Bat ist von Tabs Outliner inspiriert und importiert dessen Exportdateien. Es ist ein eigenständiges Programm ohne Code daraus und hat nichts mit dessen Entwickler zu tun.
```

### Category

The same as in English (the category is not per language).

### Graphics

From `npm run screenshots`, in `local/store/chrome/de/`: the screenshots `01`–`05` (1280×800; the store takes five, so the sixth waits in `extra/` in case the dashboard ever takes one more) and the small promo tile `promo-440x280`. Which picture shows what: [README](README.md#screenshots).
