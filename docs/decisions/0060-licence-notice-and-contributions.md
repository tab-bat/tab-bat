# 0060. AGPL for extension and server, name and icon kept, contributions with a sign-off

Status: accepted

## Context

Tab-Bat started under MIT and moved to the AGPL; the reasons were only in a private ticket. The README asked forks to use their own name and icon, but no licence text said so. The packages carried neither Tab-Bat's licence nor the notices of the code from other projects they bundle (the minifier removes the comments), although those licences ask for it. The repository did not say under which terms contributions come in.

## Decision

- **AGPL-3.0-or-later for the extension and the server.** Whoever passes Tab-Bat on, changed or not, or offers a changed server to others over a network, passes on the source under the same licence. Nobody can sell a closed copy of it.
- **Name and icon are not licensed.** `NOTICE` holds additional terms under section 7 of the AGPL (paragraphs c and e): the licence gives no right to the name "Tab-Bat" and its icon, and a changed version that is passed on gets a name and icon of its own. The README says the same in short.
- **Contributions under the Developer Certificate of Origin**, not a contributor licence agreement: each commit carries a `Signed-off-by:` line (`git commit -s`), by which the author certifies that they may give it under the project's licence. Contributions come in under AGPL-3.0-or-later, like the rest.
- **Every package carries the licences.** The build writes `LICENSE`, `NOTICE` and a generated `THIRD-PARTY-LICENSES.txt` (one block per package whose code is in the bundle, with its licence text) into both extension packages; `npm run zip` fails when one is missing. The server image carries `LICENSE`, `NOTICE` (copies in `server/`, kept equal by a test) and the licence of `ws`, its one dependency.
- **Security reports go through GitHub's private vulnerability reporting** (`SECURITY.md`).

## Why

The maintainer may later offer the Tab-Bat server as a paid hosted service, with its source staying open. The AGPL allows that to the maintainer as to anyone, without owning the contributions: a hosted service under the AGPL publishes its source, which is the case anyway. So no CLA is needed; it would only be needed to sell licences under other terms, which is not planned. The DCO is the lightest way to know that a contribution may be given at all.

## Rejected alternatives

- MIT (the start): allows closed copies of Tab-Bat under its name in the stores.
- GPL without "Affero": a changed server offered over the network would not have to publish its source.
- A CLA: puts off contributors, and is needed only for a dual licence.
- The name and icon only as a request in the README: has no effect beyond politeness.
- A copy of the licence texts of other projects kept by hand: goes out of date with the next update; the build knows what it bundled.

## Consequences

- A new runtime dependency of the extension appears in `THIRD-PARTY-LICENSES.txt` by itself; a new dependency of the server fails the server's licence test until the Dockerfile copies its licence.
- Pull requests without a sign-off are asked for one before they are merged.
