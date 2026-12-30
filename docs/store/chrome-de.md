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
Tab-Bat zeigt alle deine Browserfenster und ihre Tabs als einen Baum, in einem eigenen Fenster. Es hebt geschlossene Fenster auf: benannte dauerhaft, die anderen eine Zeit lang im Archiv.

WAS ES KANN

• Der Baum: Fenster und Tabs, Tabs unter dem Tab, aus dem sie kamen, Notizen, Trenner und Abschnitte, und die Tabgruppen des Browsers. Die Zahlen oben zeigen, wie viele von allen Fenstern und Tabs offen sind, etwa „4/25“.
• Schließen und behalten: Geschlossene Fenster werden aufgehoben. Benannte und favorisierte bleiben dauerhaft als gespeicherte Fenster, die anderen eine Zeit lang im Archiv. Mit „In der Liste behalten“ bleibt auch ein Fenster ohne Namen dauerhaft, und mit „Ins Archiv verschieben“ räumst du eines selbst weg. Ein Klick öffnet sie wieder, als Ganzes oder Tab für Tab. Ein Fenster, das du Tab für Tab abarbeitest, zeigt „Geht als Nächstes auf“ an dem Tab, der als Nächstes aufgeht, auch auf deinen anderen Geräten, und mit „Warteschlange ›“ legst du fest, welche Tabs zuerst aufgehen.
• Arbeitsspeicher und Start: Entlade Tabs, die du gerade nicht brauchst, und öffne ein großes gespeichertes Fenster, ohne seine Tabs zu laden. „Fehlende Titel holen“ holt die Titel gespeicherter Tabs, die nur ihre Adresse zeigen. Fenster und Abschnitte mit „Beim Start öffnen“ gehen auf, wenn der Browser startet.
• Listen: Fenster gehören zu Listen, zum Beispiel „Arbeit“ und „Zuhause“. Jedes Gerät wählt, welche Listen es lädt. „Fenster sortieren ›“ ordnet die Fenster einer Liste oder eines Abschnitts einmal, nach Name, Anzahl der Tabs oder letzter Nutzung. Listen, die neu auf ein Gerät kommen, bleiben dort „Nicht geladen“, bis du sie lädst.
• Private Fenster stehen im Baum, solange sie offen sind. Gespeichert werden sie nie, außer du übernimmst eines in eine Liste, fügst nach einer Rückfrage von Tab-Bat einen Link oder eine Seite daraus hinzu oder lässt eine private Liste ihre Fenster privat öffnen. Eine private Liste hat einen eigenen Schlüssel. (Damit Tab-Bat private Fenster sieht, erlaube es im Inkognito-Modus.)
• Suche im Baum, und aus der Adressleiste mit dem Stichwort „tb“. Wenn du es einschaltest, sucht Tab-Bat auch im Text der Seiten, die gerade offen sind und die du danach lädst. Das ist standardmäßig aus, und der Text bleibt auf deinem Gerät. „Nach Zustand filtern“ neben der Suche zeigt nur offene, nur gespeicherte Einträge oder nur Favoriten.
• Auch für große Bäume: Hunderte Fenster und Tausende Tabs bleiben flüssig.
• Favoriten und eine Schnellwahl (Alt+Umschalt+F), Tastenkürzel für fast alles, Rückgängig und Wiederholen.
• Rechtsklick-Menüs: „Tab-Bat: Link hinzufügen zu ›“ auf einem Link bringt ihn in ein Fenster oder eine Tabgruppe. Ist das Fenster offen, geht der Link dort im Hintergrund auf, sonst wird er für später gespeichert. In der Seite selbst fügt „Tab-Bat › Diese Seite hinzufügen zu ›“ auf dieselbe Weise eine Kopie der Seite hinzu, und die Seite bleibt offen. „Tab-Bat › Diesen Tab verschieben nach ›“ verschiebt den Tab selbst, mit den Tabs unter ihm im Baum. „Verschieben ›“ im Baum bietet dieselben Ziele. Jedes Menü lässt sich in den Einstellungen ausschalten.
• Der Baum in der Seitenleiste des Browsers (Alt+Umschalt+S öffnet und schließt sie), und Andocken: das Tab-Bat-Fenster am Bildschirmrand, die Browserfenster daneben.
• Abgleich ohne Konto: Ein Speicherort, den du wählst, hält deine Listen außerhalb des Browsers und gleicht sie zwischen deinen Geräten ab. Das geht auch zwischen Chrome und Firefox. Das kann ein Ordner sein, den das Programm deiner Cloud abgleicht (OneDrive, Dropbox, Google Drive, Nextcloud, Syncthing …), ein WebDAV-Server oder ein Tab-Bat-Server, den du selbst betreibst. Standardmäßig wird alles auf deinem Gerät verschlüsselt, mit einem Schlüssel, den nur deine Geräte haben.
• Sicherheitsnetz: automatische Backups und auf Wunsch ein Backup in den Download-Ordner. Export und Import, auch von Lesezeichen-Dateien und den Exportdateien der am Ende genannten Erweiterung.
• Mehrere Browser-Profile: Gib jedem einen Namen und eine Farbe (anfangs aus). Der Name steht im Titel des Tab-Bat-Fensters, die Farbe in einem Streifen oben und der erste Buchstabe am Symbol in der Symbolleiste.
• Oberfläche auf Deutsch und Englisch; helle, dunkle und kontrastreiche Farben.

DATENSCHUTZ

Ohne Speicherort bleibt alles im Browser. Mit einem gehen deine Listen nur an den Speicherort, den du eingerichtet hast, standardmäßig Ende-zu-Ende-verschlüsselt. Nichts geht an den Entwickler, und es gibt keine Analyse.

Es gibt kein Konto, keinen Server des Entwicklers, kein Tracking und keine Werbung. Wie der Browser selbst kann der Baum das Symbol eines Tabs von dessen Website laden. „Fehlende Titel holen“ öffnet die Seiten gespeicherter Tabs kurz, nur wenn du es auswählst, und die Websites sehen einen Besuch. Was wo gespeichert ist und was ein Speicherort trotzdem sieht: https://tab-bat.com/de/datenschutz/

BERECHTIGUNGEN

Tab-Bat braucht Zugriff auf deine Tabs und Tabgruppen, um sie zu zeigen. Dazu kommen einige Berechtigungen, bei denen der Browser nicht warnt, etwa für den regelmäßigen Abgleich. Was weiter reicht, erfragt Tab-Bat erst, wenn du die Funktion einschaltest, die es braucht, und gibt es beim Ausschalten zurück. Das sind der Zugriff auf die Adresse eines WebDAV- oder Tab-Bat-Servers, wenn du ihn verbindest, der Zugriff auf alle Seiten für die Suche im Text der Seiten und Downloads für das Backup in den Download-Ordner.

OPEN SOURCE

Tab-Bat ist freie Software unter der GNU Affero General Public License (AGPL-3.0-or-later). Quellcode, Fragen und Fehlermeldungen: https://github.com/tab-bat/tab-bat

Tab-Bat ist von Tabs Outliner inspiriert und importiert dessen Exportdateien. Es ist ein eigenständiges Programm ohne Code daraus und hat nichts mit dessen Entwickler zu tun.
```

### Category

The same as in English (the category is not per language).

### Graphics

From `npm run screenshots`, in `local/store/chrome/de/`: the screenshots `01`–`05` (1280×800; the store takes five, so the sixth waits in `extra/` in case the dashboard ever takes one more) and the small promo tile `promo-440x280`. Which picture shows what: [README](README.md#screenshots).
