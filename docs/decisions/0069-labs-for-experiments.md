# 0069. Labs: experiments the user switches on, until they graduate or go

Status: accepted (where Labs sits on the page: [0103](0103-start-over-ends-the-settings-page.md))

## Context

Some changes cannot be judged in the test browser: whether a large tree feels faster, and whether its scrollbar still follows the mouse, depends on the user's own data, screen and habits. Tab-Bat 0.14.1–0.14.4 shipped estimated heights for windows out of view and had to take them back (the scrollbar ran behind the mouse while it was dragged); 0.48.12 shipped `content-visibility` on window blocks, and the maintainer saw the same lag with 451 windows and 6,092 tabs. A change like that should be tried by those who want it, without being the default for everyone, and be easy to switch off again.

## Decision

- The settings page has a last normal section, **Labs** (the red "Start over" box ends the page, see [0103](0103-start-over-ends-the-settings-page.md)). It holds experiments: new ways of doing something that may change or go away. Each is a switch with a one-line description of what it changes and, where known, what it may cost. The section says that they may change or go away.
- An experiment is **off unless the user switches it on**. An experiment that replaces something shipped on may start on, and says "On at first".
- Only the user's own choices are stored (`labs` in `storage.local`, read through `labsOf` in `src/lib/labs.ts`, which checks the stored value and fills in each default). An experiment dropped from the code is ignored where it is still stored.
- Labs stays **on this device**: not in settings files, setup codes, the browser's sync or a storage location, since an experiment may behave differently on another machine. "Reset settings" offers Labs as a part of its own.
- What an experiment does is in the help (part "Labs") and in `docs/FEATURES.md` under "Labs".
- **Graduating**: an experiment that has proved itself (no open bugs against it, measured on real data, and kept on by those who tried it for at least one minor version) becomes a normal part of Tab-Bat: always on, or a normal setting in its section with the stored choice carried over. Its Labs switch goes.
- **Dropping**: an experiment that does not prove itself is taken out with a line in the changelog; its stored choice is ignored from then on.

## Consequences

- A view that depends on an experiment waits until the choices are read (`labsKnown` in the tree client), so that a large tree is not first drawn one way and then the other.
- First experiments: "Skip drawing windows out of view" (`content-visibility`, off since the maintainer's report of a lagging scrollbar) and "Virtual tree" (only the rows near the view in the page).
