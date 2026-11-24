# 0052. One writer for an entry's list

Status: accepted; extends [0021](0021-private-windows.md) and [0004](0004-private-data-stays-private.md)

## Context

Every review found entries that moved between a private and a normal list on a path nobody thought of as a privacy path: undo, repair, import, sync, a fallback. Each was fixed where it was found, and the next one came from another path. The rule "only the confirmed move crosses" was written down but enforced nowhere.

## Decision

- "Private" for this rule means kept private: the private windows and every private list (sealed with its own key), whether or not it opens private windows. `src/lib/tree/private-list.ts` is the only place that decides privacy; it names the three senses (never stored, opens privately, kept private) and how they differ.
- An entry that exists before and after a step and whose list changes between kept private and normal is a crossing. Saving (`Commit.flush`, and saving with parked lists) refuses every crossing unless the step carries the mark of a named path. Each path sets its mark in one place: the confirmed move, a move the user makes in the tree or in the browser, taking open windows into a list, a list leaving (its windows go to the default list), and undo or redo of a step that crossed with that mark.
- A refused entry goes back into its old list, saved: to the top level, below its old parent if that is still there, or into a new "Found again" window. Nothing is deleted. The diagnostic log notes the kind of step only, never ids.

## Rejected alternatives

- A check on every path that changes a list id: that is what failed three reviews in a row.
- Refusing the whole step: other changes in it would be lost.

## Consequences

- A new path that has to cross needs its own mark, named in `CrossingPath`; without it, its test shows the entry not moving.
- New and deleted entries are not crossings: copies (import, "keep its tabs") are judged where they are made.
