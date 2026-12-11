# Firefox Add-ons, German

The listing on addons.mozilla.org (AMO) in German, the German version notes, and the German privacy policy. The data collection declaration, the license and the notes for reviewers are not per language: [firefox-en.md](firefox-en.md). Which form field each block goes into: [README](README.md).

## Listing

### Name

Taken from the package (`extName` in `public/_locales/de/messages.json`):

```text
Tab-Bat
```

### Summary

At most 250 characters.

```text
Zeigt alle deine Fenster und Tabs als einen Baum und hebt geschlossene Fenster auf: gespeicherte Fenster, Listen, private Listen, Backups und Abgleich über einen Speicherort deiner Wahl. Open Source, keine Analyse.
```

### Description

```text
Tab-Bat zeigt alle deine Browserfenster und ihre Tabs als einen Baum, in einem eigenen Fenster. Es hebt geschlossene Fenster auf: benannte dauerhaft, die anderen eine Zeit lang im Archiv.

WAS ES KANN

• Der Baum: Fenster und Tabs, Tabs unter dem Tab, aus dem sie kamen, Notizen, Trenner und Abschnitte, und die Tabgruppen des Browsers.
• Schließen und behalten: Geschlossene Fenster werden aufgehoben. Benannte und favorisierte bleiben dauerhaft als gespeicherte Fenster, die anderen eine Zeit lang im Archiv. Ein Klick öffnet sie wieder, als Ganzes oder Tab für Tab.
• Arbeitsspeicher und Start: Entlade Tabs, die du gerade nicht brauchst, und öffne ein großes gespeichertes Fenster, ohne seine Tabs zu laden. Fenster und Abschnitte mit „Beim Start öffnen“ gehen auf, wenn der Browser startet.
• Listen: Fenster gehören zu Listen, zum Beispiel „Arbeit“ und „Zuhause“. Jedes Gerät wählt, welche Listen es lädt. „Fenster sortieren ›“ ordnet die Fenster einer Liste oder eines Abschnitts einmal, nach Name, Anzahl der Tabs oder letzter Nutzung. Listen, die neu auf ein Gerät kommen, bleiben dort „Nicht geladen“, bis du sie lädst.
• Private Fenster stehen im Baum, solange sie offen sind. Gespeichert werden sie nie, außer du übernimmst eines in eine Liste, fügst nach einer Rückfrage von Tab-Bat einen Link oder eine Seite daraus hinzu oder lässt eine private Liste ihre Fenster privat öffnen. Eine private Liste hat einen eigenen Schlüssel. (Damit Tab-Bat private Fenster sieht, erlaube ihm, in privaten Fenstern zu laufen.)
• Suche im Baum, und aus der Adressleiste mit dem Stichwort „tb“. Wenn du es einschaltest, sucht Tab-Bat auch im Text der Seiten, die du lädst. Das ist standardmäßig aus, und der Text bleibt auf deinem Gerät. „Nach Zustand filtern“ neben der Suche zeigt nur offene, nur gespeicherte Einträge oder nur Favoriten.
• Auch für große Bäume: Hunderte Fenster und Tausende Tabs bleiben flüssig.
• Favoriten und eine Schnellwahl (Alt+Umschalt+F), Tastenkürzel für fast alles, Rückgängig und Wiederholen.
• Link oder Seite hinzufügen: Ein Rechtsklick auf einen Link in einer Seite bringt ihn in ein Fenster oder eine Tabgruppe. Ist das Fenster offen, geht der Link dort im Hintergrund auf, sonst wird er für später gespeichert. Ein Rechtsklick in die Seite selbst fügt auf dieselbe Weise eine Kopie der Seite hinzu, und die Seite bleibt offen.
• Der Baum in der Seitenleiste von Firefox, „Neuer Tab darunter“ im Menü der Tableiste, und auf Wunsch öffnen gespeicherte Tabs wieder in ihrer Tab-Umgebung.
• Abgleich ohne Konto: Ein Speicherort, den du wählst, hält deine Listen außerhalb des Browsers und gleicht sie zwischen deinen Geräten ab. Das geht auch zwischen Firefox und Chrome. In Firefox ist das ein WebDAV-Server oder ein Tab-Bat-Server, den du selbst betreibst (ein lokaler Ordner geht nur in Chrome). Standardmäßig wird alles auf deinem Gerät verschlüsselt, mit einem Schlüssel, den nur deine Geräte haben.
• Sicherheitsnetz: automatische Backups und auf Wunsch ein Backup in den Download-Ordner. Export und Import, auch von Lesezeichen-Dateien und den Exportdateien der am Ende genannten Erweiterung.
• Oberfläche auf Deutsch und Englisch; helle, dunkle und kontrastreiche Farben.

DATENSCHUTZ

Ohne Speicherort bleibt alles im Browser. Mit einem gehen deine Listen nur an den Speicherort, den du eingerichtet hast, standardmäßig Ende-zu-Ende-verschlüsselt. Nichts geht an den Entwickler, und es gibt keine Analyse.

Wenn du WebDAV oder einen Tab-Bat-Server verbindest, fragt Firefox nach „Surf-Aktivität“. Bei Tab-Bat sind das die Adressen und Titel deiner Tabs, und sie gehen nur an deinen eigenen Speicherort, nie an den Entwickler. Es gibt kein Konto, keinen Server des Entwicklers, kein Tracking und keine Werbung. Wie der Browser selbst kann der Baum das Symbol eines Tabs von dessen Website laden. Mehr dazu: https://tab-bat.com/de/datenschutz/

BERECHTIGUNGEN

Tab-Bat braucht Zugriff auf deine Tabs und Tabgruppen, um sie zu zeigen. Dazu kommen einige Berechtigungen, bei denen der Browser nicht warnt, etwa für den regelmäßigen Abgleich. Was weiter reicht, erfragt Tab-Bat erst, wenn du die Funktion einschaltest, die es braucht, und gibt es beim Ausschalten zurück. Das sind der Zugriff auf die Adresse eines WebDAV- oder Tab-Bat-Servers, wenn du ihn verbindest, der Zugriff auf alle Seiten für die Suche im Text der Seiten, Downloads für das Backup in den Download-Ordner und Cookies, um gespeicherte Tabs in ihrer Tab-Umgebung zu öffnen. Firefox braucht diese Berechtigung für Tab-Umgebungen; Tab-Bat liest keine Cookies.

OPEN SOURCE

Tab-Bat ist freie Software unter der GNU Affero General Public License (AGPL-3.0-or-later). Quellcode, Fragen und Fehlermeldungen: https://github.com/tab-bat/tab-bat

Tab-Bat ist von Tabs Outliner inspiriert und importiert dessen Exportdateien. Es ist ein eigenständiges Programm ohne Code daraus und hat nichts mit dessen Entwickler zu tun.
```

### Graphics

AMO keeps one set of screenshots for all languages; only their captions are per language. The pictures are the English ones in `local/store/firefox/` (see [firefox-en.md](firefox-en.md#graphics)); the German captions, one per picture, in this order:

```text
01 Alle Fenster und Tabs als Baum
02 Fenster schließen, später weitermachen
03 Schnell gefunden
04 Deine Listen, auf allen Geräten
05 Auch für sehr viele Tabs
06 Hell, dunkel oder bunt
```

## Version notes

The German release notes of the version, added after the upload (see [README](README.md)); same source and rules as in [firefox-en.md](firefox-en.md#version-notes).

```text
Neu in 1.4:
• Fenster einmal sortieren: Klicke mit rechts auf den Kopf einer Liste oder eine Abschnittsüberschrift und wähle „Fenster sortieren ›“. Das ordnet ihre Fenster nach Name, Anzahl der Tabs oder letzter Nutzung, und Rückgängig nimmt es zurück.
• Nach Zustand filtern: Der Knopf neben der Suche zeigt nur offene Einträge, nur gespeicherte oder nur Favoriten, auch zusammen mit einer Suche.
• „Tab-Bat: Diese Seite hinzufügen zu ›“ im Menü einer Seite fügt eine Kopie der Seite einem Fenster oder einer Tabgruppe hinzu, wie „Link hinzufügen zu“ es mit Links macht. Die Seite bleibt offen.
• Ein Fenster auf „Nur einzeln öffnen“ geht jetzt mit seinen angehefteten Tabs auf und, wenn es Tab für Tab abgearbeitet wird, mit seinem nächsten Tab, auch mit „Beim Start öffnen“. Bisher ging es gar nicht auf.
• Neue Listen kommen auf einem Gerät als „Nicht geladen“ an, auch wenn du es neu einrichtest, und zeigen dort nichts im Baum. Unter Einstellungen → Listen wählst du, welche du lädst. Kommen später Listen an, sagt ein Hinweis, wie viele.
• Ein gespeichertes Fenster, von dem beim Schließen nur einige Tabs offen waren, wird wiedererkannt, wenn der Browser diese Tabs zurückbringt.
• Kontextmenü mit der Tastatur: Enter oder → auf „Verschieben ›“ und Ähnlichem setzt den Fokus auf die erste Wahl, „‹ Zurück“, ← oder Esc führen zurück.
• Dazu Fehlerbehebungen bei privaten Listen, beim Abgleich und bei Backups.
```

## Privacy policy

The German text for AMO's privacy policy field, if the listing gets one per language:

```text
Ohne Speicherort bleibt alles im Browser. Mit einem gehen deine Listen nur an den Speicherort, den du eingerichtet hast, standardmäßig Ende-zu-Ende-verschlüsselt. Nichts geht an den Entwickler, und es gibt keine Analyse.

Tab-Bat hat kein Konto, keinen Server des Entwicklers, keine Analyse, kein Tracking, keine Werbung und keinen nachgeladenen Code. Es verkauft keine Daten und gibt sie an niemanden weiter.

Im Browser gespeichert: deine Listen mit ihren Fenstern und Tabs (Adressen, Titel, Notizen), automatische Backups, Einstellungen (mit Zugang und Schlüssel eines Speicherorts, den du einrichtest), der Text von Seiten nur, wenn du die Suche im Text der Seiten einschaltest (nie aus privaten Fenstern), und ein Diagnose-Protokoll ohne Titel und Adressen. Private Fenster bleiben nur im Arbeitsspeicher, außer du übernimmst eines in eine Liste oder lässt eine private Liste ihre Fenster privat öffnen (diese Liste speichert sie, versiegelt mit ihrem eigenen Schlüssel). Ein einzelner Link oder eine Seite aus einem privaten Fenster kommt in eine Liste (mit deren Schlüssel versiegelt, wenn sie privat ist), wenn du „Tab-Bat: Link hinzufügen zu“ oder „Tab-Bat: Diese Seite hinzufügen zu“ benutzt und auf die Nachfrage von Tab-Bat Ja sagst. Nur Adresse und Titel kommen mit.

Den Browser verlässt nur, was du einrichtest. An einen WebDAV- oder Tab-Bat-Server, den du verbindest, gehen deine Listen, Angaben zu den Geräten, tägliche Backups und, wenn du es wählst, deine Einstellungen. Sie sind auf dem Gerät verschlüsselt, mit einem Schlüssel, den nur deine Geräte haben, außer du hast unter „Verschlüsselung“ „Keine“ gewählt. Dateien, die du speicherst (Exporte, Backups in den Download-Ordner, das Diagnose-Protokoll), liegen dort, wo du sie speicherst. Wie der Browser selbst kann der Baum das Symbol eines Tabs von dessen Website laden.

Wenn du Tab-Bat entfernst, löscht der Browser alles, was Tab-Bat in ihm gespeichert hat.

Die vollständige Erklärung, mit dem, was ein Speicherort trotz Verschlüsselung sieht: https://tab-bat.com/de/datenschutz/
```
