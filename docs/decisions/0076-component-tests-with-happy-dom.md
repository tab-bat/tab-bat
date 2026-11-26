# 0076. Component tests: Testing Library in happy-dom, not Vitest's browser mode

Status: accepted; adds to [0034](0034-tests-and-tooling.md)

## Context

The `.svelte` files hold about 12,000 lines. Their logic is moved into `.ts` modules where it can be ([0002](0002-pure-logic-thin-browser-glue.md)), but what a component does with a click, a key or a dialog was covered only by the type check and the Chrome flows of the browser tests, which reach few of the questions and edits. Two ways to render a component in a test were weighed:

- **Vitest's browser mode** renders in a real browser through Playwright or WebdriverIO. It needs one of them as a new dev dependency, a browser of its own for them, and a second way of starting tests next to puppeteer; it is slower to start and harder to run on a machine without that browser.
- **`@testing-library/svelte` with a DOM made in Node** (happy-dom or jsdom) runs in the same Vitest run as the unit tests, with Svelte 5's runes compiled as for the extension. happy-dom is the smaller and faster of the two and has what the dialogs need (`showModal`, `close`, the `cancel` event).

## Decision

- Components with behaviour are tested with `@testing-library/svelte` in happy-dom. The files are named `*.component.test.ts` and run in their own Vitest project (`components` in `vitest.config.ts`), which resolves Svelte's browser code and empties the page after each test; all other tests stay in Node (`unit`). `npx vitest run` and `npm run coverage` run both.
- A test renders the real component with a real `TreeClient` behind a fake connection to the background (`connectedView` in `src/test/view.ts`) and asserts what the user sees and what the view sends, not the component's inner state.
- What happy-dom does not do, such as layout, scrolling, drag and drop with real positions, `<details>` opening on a click, canvas pixels and focus moving with Tab, stays with the browser tests.
- New dev dependencies are pinned to exact versions: `@testing-library/svelte` (MIT) and `happy-dom` (MIT); what they bring along is MIT, Apache-2.0 or BSD-2-Clause. None of it is bundled.

## Consequences

- A component with a question, an edit field or a keyboard path gets a component test next to it; the browser tests keep what needs a real browser.
- Vitest's browser mode can be added later for what happy-dom cannot show, as a third project, without changing these tests.
