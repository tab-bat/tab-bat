# 0034. Test layers and tooling

Status: accepted

## Context

Unit tests alone did not catch everything: several data loss and privacy bugs were found only by reviews, and deliberate mutations left the suite green.

## Decision

- Unit tests (Vitest) for all logic; regression tests must fail without their fix. Merge and order algorithms have randomized property tests that assert convergence and that nothing is lost.
- Browser tests (`npm run test:browser`, puppeteer with the headless test Chrome) for restarts, a sleeping service worker, private windows, event sequences and several devices. Known open bugs run as `todo`.
- Type-aware ESLint for selected rules (floating promises, misused promises, exhaustive switches, awaiting non-promises), `knip` without findings, `svelte-check`, Prettier. Coverage is measured (`npm run coverage`).
- No `any`, no `@ts-ignore`, every silent `catch` says why.

## Rejected alternatives

- The full type-checked rule set: the rest found nothing real.

## Consequences

- The checks in `docs/RELEASING.md` run before every release; the browser tests for larger changes.
