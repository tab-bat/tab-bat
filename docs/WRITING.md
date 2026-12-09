# Writing texts

How Tab-Bat's user-facing texts are written: the interface, the help, the news, the website, the store texts, the README and the privacy policy. The goal is plain prose that a person would write, with every fact kept. Documents written for contributors and agents (`docs/decisions/`, `docs/PITFALLS.md`, CONTRIBUTING.md and the like) do not follow this guide; precision matters more than sound there.

Each rule below has a bad and a good example, in English and in German. German texts are written for German readers, not translated from the English ones (CONTRIBUTING, "Texts and interface").

## What never changes

A rewrite changes the sound, never the content. Before and after say the same:

- Every fact, condition, number, default, limit and exception stays, with the same meaning. A shorter sentence that drops an "only", an "unless" or a "by default" is wrong.
- The words of the [glossary](../src/lib/i18n/GLOSSARY.md), and the website's terms ([website/README.md](../website/README.md#terms)). No synonym for variety.
- Names of buttons, menu entries and settings stay exactly as the interface writes them, in its quotes (`quoted-labels.test.ts` checks some).
- Fixed texts stay word for word: the privacy statement and the short form of what Tab-Bat keeps ([website/README.md](../website/README.md#key-messages)).
- The length limits of the store texts ([docs/store/](store/README.md)).

When a sentence cannot get simpler without losing one of these, leave it as it is.

## Voice: plain and factual

Tab-Bat's texts use what humanizer-de calls the "Sachlich" register: neutral, for a website or documentation, with a quiet voice.

- Address the reader as "you", in German as "du". The text has no "I" and no "we" of its own.
- Say what Tab-Bat does, then what the reader can do. Short sentences, of mixed length.
- No invented warmth: no "Of course", "Simply", no German modal particles ("ja", "eben", "halt", "einfach" as filler).
- No hype, no inflated significance, no closing flourish.
- A passive is fine when the actor does not matter ("is deleted on all devices").

## Rules

### 1. "X, not Y" at most once per paragraph

A contrast with something nobody claimed adds weight, not information. Keep it only where the reader could really get it wrong, and then once per paragraph. The same holds for "not X but Y", "not just X", the German „nicht X, sondern Y“ and the clipped tail ("…, no guessing").

> Bad: Tab-Bat keeps the windows, not just the tabs. It saves them at once, not at the end of the day.
> Good: Tab-Bat keeps whole windows and saves every change at once.

> Schlecht: Tab-Bat merkt sich nicht nur Tabs, sondern ganze Fenster. Es speichert sofort, nicht erst am Abend.
> Gut: Tab-Bat merkt sich ganze Fenster und speichert jede Änderung sofort.

Allowed: "A storage location still sees structure, not the entries." The reader may well think it sees nothing.

### 2. At most one colon per sentence

A colon promises one explanation. Two colons, or a colon after a semicolon after a colon, make the reader re-parse. Split the sentence.

> Bad: Connecting tells you its state: empty: this device makes the key.
> Good: When you connect a storage location, Tab-Bat checks whether it is empty. If it is, this device makes the key.

> Schlecht: Beim Verbinden zeigt sich der Stand: leer: Dieses Gerät erzeugt den Schlüssel.
> Gut: Wenn du einen Speicherort verbindest, prüft Tab-Bat, ob er leer ist. Ist er leer, erzeugt dieses Gerät den Schlüssel.

### 3. Split sentences that stack three or more conditions

"If A, unless B, while C, with D" makes the reader hold everything at once. Give each condition its own sentence, or turn the cases into a list. Keep every condition.

> Bad: When the active tab closes while more than one other tab stays open, unless it is pinned, the first one comes to the front if the window is set to the next one.
> Good: When the active tab closes, the next tab comes to the front. This needs more than one other tab still open, and a pinned tab never comes to the front.

> Schlecht: Schließt der aktive Tab, während mehr als ein anderer offen bleibt, außer er ist angeheftet, kommt bei „den nächsten“ der erste nach vorn.
> Gut: Schließt der aktive Tab, kommt der nächste nach vorn. Dafür müssen noch mehr als ein anderer Tab offen sein; ein angehefteter kommt nie nach vorn.

### 4. Semicolons sparingly

A chain of clauses joined by semicolons reads like one long breath. Use a period where the clauses can stand alone; keep a semicolon where two short clauses belong tightly together.

> Bad: Active lists show in the tree; read-only ones show at the bottom; lists not loaded stay saved.
> Good: Active lists show in the tree. Read-only lists show at the bottom, and lists that are not loaded stay saved but out of the way.

> Schlecht: Aktive Listen stehen im Baum; lesende stehen unten; nicht geladene bleiben gespeichert.
> Gut: Aktive Listen stehen im Baum, lesende ganz unten. Nicht geladene Listen bleiben gespeichert, aber aus dem Weg.

### 5. Say it, do not stage it

No run-up before the point ("Here is how it works", "The good part:", „Kurz gesagt:“, „Das Wichtigste zuerst“). No sentence that restates the one before it, and no one-line closer that sums up ("That is all it takes.", „So einfach ist das.“).

> Bad: Here is the important part: undo takes back almost every change. That is your safety net.
> Good: Undo takes back almost every change.

> Schlecht: Das Wichtigste vorweg: Rückgängig nimmt fast jede Änderung zurück. Genau das ist dein Sicherheitsnetz.
> Gut: Rückgängig nimmt fast jede Änderung zurück.

### 6. Three items only when there are three

Lists of three that sound complete are a habit; check that each item adds something. Real lists (three kinds of storage location) stay as long as they are.

> Bad: Tab-Bat is fast, simple and reliable.
> Good: Tab-Bat stays fast with thousands of tabs.

> Schlecht: Tab-Bat ist schnell, einfach und zuverlässig.
> Gut: Tab-Bat bleibt auch bei Tausenden Tabs schnell.

### 7. No inflated words

Words that claim weight without a fact: "powerful", "seamless", "robust", "crucial", "key" (adjective), "enhance", „nahtlos“, „leistungsstark“, „entscheidend“, „maßgeschneidert“. Name the fact instead, or drop the word.

> Bad: A seamless, powerful way to sync your lists.
> Good: Your lists sync through a storage location you choose.

> Schlecht: Ein nahtloser, leistungsstarker Abgleich deiner Listen.
> Gut: Deine Listen gleichen sich über einen Speicherort ab, den du wählst.

### 8. Plain verbs

"is" and "has" instead of "serves as", "features", "offers"; in German „ist“ and „hat“ instead of „dient als“, „verfügt über“, „bietet“, „stellt … dar“.

> Bad: The list head serves as a drop target and features a context menu.
> Good: You can drop windows on the list head, and it has a context menu.

> Schlecht: Der Kopf der Liste dient als Ablageziel und verfügt über ein Kontextmenü.
> Gut: Auf den Kopf einer Liste kannst du Fenster ziehen, und er hat ein Kontextmenü.

### 9. German: verbs, not nouns

Nominal style („beim Verbinden eines Speicherorts“, „zum Zweck der Wiederherstellung“) is heavy. A verb with „du“ is lighter. Keep the noun where it is the name of a thing (the button „Importieren …“).

> Schlecht: Nach erfolgter Eingabe des Schlüssels erfolgt der Abgleich.
> Gut: Sobald du den Schlüssel eingibst, gleicht Tab-Bat ab.

The English counterpart: "upon connection of a storage location" → "when you connect a storage location".

### 10. German: no mechanical connectors

„Darüber hinaus“, „außerdem“, „ebenso“, „ferner“, „zudem“ at the start of sentence after sentence. Join the sentences or let the content connect them.

> Schlecht: Tab-Bat hebt benannte Fenster auf. Darüber hinaus hält es ein Archiv. Ebenso gibt es Backups.
> Gut: Tab-Bat hebt benannte Fenster dauerhaft auf, die anderen eine Zeit lang im Archiv, und legt Backups an.

English: "Additionally", "Furthermore", "Moreover" in a row.

### 11. German: no translated English

Word order and phrases from English sound foreign: „macht Sinn“ is accepted, but „am Ende des Tages“, „das trägt die Funktion“ (carries), „Potenzial freischalten“ are not. Ask: would a German writer say it like this without an English model?

> Schlecht: Das ist die Liste, die alles trägt.
> Gut: Auf dieser Liste baut alles auf.

### 12. No hedge on top of a hedge

One qualifier where the fact is uncertain ("should work, but are not tested"). Not two or three in a row.

> Bad: This might possibly help in some cases.
> Good: This may help.

> Schlecht: Das könnte unter Umständen eventuell helfen.
> Gut: Das kann helfen.

Note: German „eventuell“ means "possibly", never "eventually".

### 13. Write about Tab-Bat, not about the text

No "this section explains", „wie unten beschrieben“, and no history of the text ("was added to replace"), except in news and the changelog.

> Bad: This section describes how lists work. Lists hold windows.
> Good: Lists hold windows.

> Schlecht: Dieser Abschnitt erklärt, wie Listen funktionieren. Listen enthalten Fenster.
> Gut: Listen enthalten Fenster.

## Typography

- Quotes stay typographic: “…” in English, „…“ in German, ‘…’ inside them. These are not a tell here.
- Dashes: there is no written rule, so follow what the texts do. No em dash. An en dash only in number ranges (`01`–`05`) and in the title of the settings window ("Tab-Bat – Settings"); page titles on the website use a colon ("Tab-Bat: all your windows and tabs as one tree"). In running prose, a comma, a period or brackets.
- "›" marks a submenu, "…" an entry that opens a dialog or asks for input (CONTRIBUTING). "→" separates steps of a path in the settings.
- No bold in running text, no emoji, headings in sentence case.

## Before you finish

1. Compare old and new, statement by statement: every fact, condition, number, default, limit, glossary term and interface name is still there, unchanged.
2. Read the text aloud. If a sentence makes you breathe twice, split it.
3. Run the tests: `npx vitest run src/lib` for the interface and help (glossary, quoted labels, help coverage); in `website/`, `npm run verify` and `npm run glossary:check`.

## Sources

The patterns are adapted from two catalogues, read at fixed commits and written here in our own words:

- [blader/humanizer](https://github.com/blader/humanizer/tree/a32f244) at commit a32f244 (`SKILL.md`), MIT licence, itself based on Wikipedia's "Signs of AI writing".
- [marmbiz/humanizer-de](https://github.com/marmbiz/humanizer-de/tree/0d6f4f9) at commit 0d6f4f9 (`SKILL.md`, `references/`): MIT for its own material; its pattern catalogue adapts Wikipedia material under CC BY-SA 4.0 (its `NOTICE`). Only ideas are taken from it, no text; its check scripts are not used.

What is our own: rules 1 to 4 as limits (once per paragraph, one colon, three conditions, semicolons), the typography, and the constraints above.
