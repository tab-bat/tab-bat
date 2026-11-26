# 0090. The virtual list keeps its height while the scrollbar is dragged

Status: accepted

## Context

The virtual tree (Settings → Labs) counts rows not drawn yet with an estimate per kind of row and measures each row as it is drawn. On real lists (notes of many lines, sections, tab groups, notes in windows) many estimates are off, so the list's height changes a little each time rows are drawn. Chrome drags the scrollbar thumb by the pointer's steps: each change of the page's height during the drag moves the thumb away from the pointer, and the error adds up. On a generated list of 451 windows with mixed rows the thumb fell about 160 px behind the pointer in a drag of 600 px, slow or fast. In a plain page, a change of height anywhere (even far below the view) did it, while rows changing above the view with the height kept did not.

## Decision

- From a press on the page's scrollbar (left button, right of the page's content) to the release, each virtual list keeps the height it had at the press. Rows go on being drawn, measured and placed; the gap at the end of the list makes up for the difference (never below 0). The release (or the wheel, a key, the window losing the focus, a press elsewhere) lets the list follow its rows again: the change is below the view, only the thumb moves a little.
- Measuring every row in idle time beforehand is not done: it costs as much as drawing every row once (about a millisecond each, several seconds for the largest lists), has to start over after a change of width, and the height would still change while new rows come during a drag.

## Rejected alternatives

- Better estimates per kind of row (lines of a note from its length and the width): fewer and smaller changes, but every change still moves the thumb.
- Freezing the row positions during the drag: rows measured would then overlap or leave holes until the release.

## Consequences

- During a drag the list's height can differ from its rows by the estimates' error; near the end of a list whose rows turned out taller, the gap at the end cannot make up for all of it.
- Browsers that send no `pointerdown` for a press on the scrollbar (overlay scrollbars) keep the old behaviour.
