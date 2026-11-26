# 0103. "Start over" ends the settings page; Labs comes before it

Status: accepted

## Context

[0069](0069-labs-for-experiments.md) put Labs last on the settings page. The page then ended with a normal section hanging below the red "Start over" box: outside the group "More" it belongs to by its heading, without the line the other sections have, and the box with the dangerous button was no longer where such a button is expected, at the very end.

## Decision

- The red "Start over" box is the last thing on the settings page. Nothing comes after it.
- Labs is the last of the normal sections, in the group "More", directly before "Start over".
- What 0069 says about what Labs holds, where its choices are stored and how an experiment graduates or goes is unchanged.

## Rejected alternatives

- A group heading of its own ("Experiments") after the box: a heading more for one section, and the dangerous button still not at the end.

## Consequences

- A new section goes above Labs; a new destructive action for everything goes into the "Start over" box.
- `tests/browser/labs.test.mjs` holds the order of the last two sections.
