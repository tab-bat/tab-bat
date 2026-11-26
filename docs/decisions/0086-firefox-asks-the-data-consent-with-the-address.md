# 0086. Firefox asks for the data consent together with the address

Status: accepted

## Context

[0061](0061-privacy-statement-and-data-declarations.md) declares `browsingActivity` as optional data in Firefox and left open asking for it. Firefox (140 and newer) takes `data_collection` in `permissions.request`, `contains`, `getAll` and `remove`; the user can take the consent back in about:addons at any time. A request must come from a click, and an awaited browser call before it loses the click.

## Decision

- **One prompt in the connect click.** Connecting a WebDAV location, a Tab-Bat server, or taking over a WebDAV access from a setup code asks in Firefox for the address and `data_collection: ['browsingActivity']` in one `permissions.request` (`sendingAccess` in `src/lib/permissions.ts`). Declined: not connected, with a message that names both. Chrome has no such consent and asks for the address only.
- **Checked before every round sends.** The sync engine checks the consent next to the address before it opens a WebDAV location or uses the server. Without it that place pauses with the error `no-consent` ("Firefox does not allow Tab-Bat to send … Nothing was deleted."); the other places go on. Nothing is deleted, here or there.
- **A server as the only place that cannot be used says so.** Before, a server without access was left out silently, and with no other place the round counted as "off"; now its reason is the sync's status.
- **Given back with the last place that sends.** The access keeper counts the consent like an origin (`data_collection:browsingActivity`): needed while a WebDAV or server location is in use, given back when the last one is removed or switched off, by the same rules as the addresses (a sweep only at a new browser session).

## Rejected alternatives

- Asking for the consent in a second prompt after the address: the click is gone after the first prompt, so the second one would be refused.
- Keeping the consent once granted: Tab-Bat holds only what it uses; connecting again asks again in the same click.
- Stopping the sync to all places when the consent is missing: a local folder sends nothing out (and does not exist in Firefox), and the rule elsewhere is that one place stops only itself.

## Consequences

- The prompt itself cannot be answered in the headless Firefox; the browser test checks that Firefox knows the consent, does not give it at install, and accepts the shape of the request. Granting, declining and taking back are covered by unit tests and need a check in a real Firefox before a release to addons.mozilla.org.
