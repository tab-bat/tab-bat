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

• Der Baum: Fenster und Tabs, Tabs unter dem Tab, aus dem sie kamen, Notizen, Trenner und Abschnitte, und die Tabgruppen des Browsers. Die Zahlen oben zeigen, wie viele von allen Fenstern und Tabs offen sind, etwa „4/25“.
• Schließen und behalten: Geschlossene Fenster werden aufgehoben. Benannte und favorisierte bleiben dauerhaft als gespeicherte Fenster, die anderen eine Zeit lang im Archiv. Mit „In der Liste behalten“ bleibt auch ein Fenster ohne Namen dauerhaft, und mit „Ins Archiv verschieben“ räumst du eines selbst weg. Ein Klick öffnet sie wieder, als Ganzes oder Tab für Tab. Ein Fenster, das du Tab für Tab abarbeitest, zeigt „Geht als Nächstes auf“ an dem Tab, der als Nächstes aufgeht, auch auf deinen anderen Geräten, und mit „Warteschlange ›“ legst du fest, welche Tabs zuerst aufgehen.
• Arbeitsspeicher und Start: Entlade Tabs, die du gerade nicht brauchst, und öffne ein großes gespeichertes Fenster, ohne seine Tabs zu laden. „Fehlende Titel holen“ holt die Titel gespeicherter Tabs, die nur ihre Adresse zeigen. Fenster und Abschnitte mit „Beim Start öffnen“ gehen auf, wenn der Browser startet.
• Listen: Fenster gehören zu Listen, zum Beispiel „Arbeit“ und „Zuhause“. Jedes Gerät wählt, welche Listen es lädt. „Fenster sortieren ›“ ordnet die Fenster einer Liste oder eines Abschnitts einmal, nach Name, Anzahl der Tabs oder letzter Nutzung. Listen, die neu auf ein Gerät kommen, bleiben dort „Nicht geladen“, bis du sie lädst.
• Private Fenster stehen im Baum, solange sie offen sind. Gespeichert werden sie nie, außer du übernimmst eines in eine Liste, fügst nach einer Rückfrage von Tab-Bat einen Link oder eine Seite daraus hinzu oder lässt eine private Liste ihre Fenster privat öffnen. Eine private Liste hat einen eigenen Schlüssel. (Damit Tab-Bat private Fenster sieht, erlaube ihm, in privaten Fenstern zu laufen.)
• Suche im Baum, und aus der Adressleiste mit dem Stichwort „tb“. Wenn du es einschaltest, sucht Tab-Bat auch im Text der Seiten, die du lädst. Das ist standardmäßig aus, und der Text bleibt auf deinem Gerät. „Nach Zustand filtern“ neben der Suche zeigt nur offene, nur gespeicherte Einträge oder nur Favoriten.
• Auch für große Bäume: Hunderte Fenster und Tausende Tabs bleiben flüssig.
• Favoriten und eine Schnellwahl (Alt+Umschalt+F), Tastenkürzel für fast alles, Rückgängig und Wiederholen.
• Rechtsklick-Menüs: „Tab-Bat: Link hinzufügen zu ›“ auf einem Link bringt ihn in ein Fenster oder eine Tabgruppe. Ist das Fenster offen, geht der Link dort im Hintergrund auf, sonst wird er für später gespeichert. In der Seite selbst fügt „Tab-Bat › Diese Seite hinzufügen zu ›“ auf dieselbe Weise eine Kopie der Seite hinzu, und die Seite bleibt offen. „Tab-Bat › Diesen Tab verschieben nach ›“ verschiebt den Tab selbst, mit den Tabs unter ihm im Baum. „Verschieben ›“ im Baum bietet dieselben Ziele. Jedes Menü lässt sich in den Einstellungen ausschalten.
• Der Baum in der Seitenleiste von Firefox, „Neuer Tab darunter“ im Menü der Tableiste, und auf Wunsch öffnen gespeicherte Tabs wieder in ihrer Tab-Umgebung.
• Abgleich ohne Konto: Ein Speicherort, den du wählst, hält deine Listen außerhalb des Browsers und gleicht sie zwischen deinen Geräten ab. Das geht auch zwischen Firefox und Chrome. In Firefox ist das ein WebDAV-Server oder ein Tab-Bat-Server, den du selbst betreibst (ein lokaler Ordner geht nur in Chrome). Standardmäßig wird alles auf deinem Gerät verschlüsselt, mit einem Schlüssel, den nur deine Geräte haben.
• Sicherheitsnetz: automatische Backups und auf Wunsch ein Backup in den Download-Ordner. Export und Import, auch von Lesezeichen-Dateien und den Exportdateien der am Ende genannten Erweiterung.
• Mehrere Browser-Profile: Gib jedem einen Namen und eine Farbe (anfangs aus). Der Name steht im Titel des Tab-Bat-Fensters, die Farbe in einem Streifen oben und der erste Buchstabe am Symbol in der Symbolleiste.
• Oberfläche auf Deutsch und Englisch; helle, dunkle und kontrastreiche Farben.

DATENSCHUTZ

Ohne Speicherort bleibt alles im Browser. Mit einem gehen deine Listen nur an den Speicherort, den du eingerichtet hast, standardmäßig Ende-zu-Ende-verschlüsselt. Nichts geht an den Entwickler, und es gibt keine Analyse.

Wenn du WebDAV oder einen Tab-Bat-Server verbindest, fragt Firefox nach „Surf-Aktivität“. Bei Tab-Bat sind das die Adressen und Titel deiner Tabs, und sie gehen nur an deinen eigenen Speicherort, nie an den Entwickler. Es gibt kein Konto, keinen Server des Entwicklers, kein Tracking und keine Werbung. Wie der Browser selbst kann der Baum das Symbol eines Tabs von dessen Website laden. „Fehlende Titel holen“ öffnet die Seiten gespeicherter Tabs kurz, nur wenn du es auswählst, und die Websites sehen einen Besuch. Mehr dazu: https://tab-bat.com/de/datenschutz/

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
Neu in 1.6:
• Eine Warteschlange, Tab für Tab: „Warteschlange ›“ im Kontextmenü gespeicherter Tabs legt fest, was in einem Fenster, das du Tab für Tab abarbeitest, als Nächstes aufgeht. Zahlen zeigen die Reihenfolge, und du kannst Tabs auf eine Zahl ziehen. Die Warteschlange wird abgeglichen.
• „Mit dem Fenster öffnen“ im Kontextmenü eines Tabs, in Fenstern, deren Tabs sich nur einzeln oder Tab für Tab öffnen: Der Tab geht wie ein angehefteter mit seinem Fenster auf, an seinem eigenen Platz.
• „Ins Archiv verschieben“ bringt ein Fenster dorthin, offen oder gespeichert. Du kannst es auch auf das Archiv ziehen. Name und Favoritenmarke behält es. „In die Liste zurückholen“ holt es zurück, ohne es zu öffnen.
• „In der Liste behalten“ für Fenster ohne Namen: Geschlossen bleiben sie mit allen Tabs in der Liste, wie benannte. Deine anderen Geräte brauchen dafür auch 1.6.
• Leichter ziehen im Baum: Am Zeiger steht, wo die Einträge landen, Stellen, die nichts aufnehmen, sind ausgegraut, und zugeklappte Einträge öffnen sich, wenn der Zeiger darauf ruht.
• „Fehlende Titel holen“ im Kontextmenü eines Fensters, einer Tabgruppe oder einer Auswahl holt die Titel gespeicherter Tabs, die nur ihre Adresse zeigen. Tab-Bat öffnet ihre Seiten kurz im Hintergrund, die Websites werden also besucht, und die Seiten stehen danach in der Chronik des Browsers.
• Die Einstellungen haben eine Suche, links oben.
• Rückgängig nimmt auch zurück, wenn du offene Tabs in ihrem Fenster umordnest oder offene Fenster zusammenführst.
• Dazu Fehlerbehebungen, unter anderem: Fehlen nach einem Systemabsturz Einträge, löscht Tab-Bat sie nicht mehr auch auf deinen anderen Geräten, und ein mit Strg+Umschalt+T zurückgeholtes Fenster wird öfter als das gespeicherte erkannt.
```

## Privacy policy

The German text for AMO's privacy policy field, if the listing gets one per language:

```text
Ohne Speicherort bleibt alles im Browser. Mit einem gehen deine Listen nur an den Speicherort, den du eingerichtet hast, standardmäßig Ende-zu-Ende-verschlüsselt. Nichts geht an den Entwickler, und es gibt keine Analyse.

Tab-Bat hat kein Konto, keinen Server des Entwicklers, keine Analyse, kein Tracking, keine Werbung und keinen nachgeladenen Code. Es verkauft keine Daten und gibt sie an niemanden weiter.

Im Browser gespeichert: deine Listen mit ihren Fenstern und Tabs (Adressen, Titel, Notizen), automatische Backups, Einstellungen (mit Zugang und Schlüssel eines Speicherorts, den du einrichtest), der Text von Seiten nur, wenn du die Suche im Text der Seiten einschaltest (nie aus privaten Fenstern), und ein Diagnose-Protokoll ohne Titel und Adressen. Private Fenster bleiben nur im Arbeitsspeicher, außer du übernimmst eines in eine Liste oder lässt eine private Liste ihre Fenster privat öffnen (diese Liste speichert sie, versiegelt mit ihrem eigenen Schlüssel). Ein einzelner Link oder eine Seite aus einem privaten Fenster kommt in eine Liste (mit deren Schlüssel versiegelt, wenn sie privat ist), wenn du „Tab-Bat: Link hinzufügen zu“ oder „Tab-Bat › Diese Seite hinzufügen zu“ benutzt und auf die Nachfrage von Tab-Bat Ja sagst. Nur Adresse und Titel kommen mit. Ebenso kommt ein Tab, den du nach einer Nachfrage aus einem privaten Fenster in ein normales verschiebst (auch mit „Tab-Bat › Diesen Tab verschieben nach“), als normaler Tab mit derselben Adresse in diese Liste, ohne seinen Verlauf.

Den Browser verlässt nur, was du einrichtest oder auswählst. An einen WebDAV- oder Tab-Bat-Server, den du verbindest, gehen deine Listen, Angaben zu den Geräten, tägliche Backups und, wenn du es wählst, deine Einstellungen. Sie sind auf dem Gerät verschlüsselt, mit einem Schlüssel, den nur deine Geräte haben, außer du hast unter „Verschlüsselung“ „Keine“ gewählt. Dateien, die du speicherst (Exporte, Backups in den Download-Ordner, das Diagnose-Protokoll), liegen dort, wo du sie speicherst. Wie der Browser selbst kann der Baum das Symbol eines Tabs von dessen Website laden. „Fehlende Titel holen“ und „Titel neu holen“ öffnen die Seiten gespeicherter Tabs kurz im Hintergrund, nur wenn du sie auswählst, und die Websites sehen einen Besuch.

Wenn du Tab-Bat entfernst, löscht der Browser alles, was Tab-Bat in ihm gespeichert hat.

Die vollständige Erklärung, mit dem, was ein Speicherort trotz Verschlüsselung sieht: https://tab-bat.com/de/datenschutz/
```
