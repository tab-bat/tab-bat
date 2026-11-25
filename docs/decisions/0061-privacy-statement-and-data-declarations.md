# 0061. One privacy statement everywhere; Firefox declares the sync as optional data

Status: accepted

## Context

The Firefox manifest declared that Tab-Bat collects no data, with the comment "Tab-Bat sends nothing anywhere", and the README said "Everything stays local in the browser". With a WebDAV or Tab-Bat server as storage location, the lists (addresses, titles, notes, open windows) and daily backups go to a server outside the browser, encrypted by default but readable when the user chose no encryption. The sources disagreed with each other and with `docs/FEATURES.md`, and there was no privacy policy, which the stores require once user data is handled.

Mozilla's page on the built-in data consent (Extension Workshop, "Firefox built-in data consent", last updated 18 October 2026) defines data transmission by reference to the add-on policies as data "collected, used, transferred, shared, or handled outside the add-on" or the local browser. It does not exempt a destination the user sets up, nor end-to-end encrypted data; the policies treat data sent to a native application the same way. An extension that collects only optional data declares `"required": ["none"]` together with its `optional` types; the valid types are `personallyIdentifyingInfo`, `healthInfo`, `financialAndPaymentInfo`, `authenticationInfo`, `personalCommunications`, `locationInfo`, `browsingActivity`, `websiteContent`, `websiteActivity`, `searchTerms`, `bookmarksInfo`, and `technicalAndInteraction` (optional only).

## Decision

- **One statement, used word for word** in the README, the manifest comment and `docs/PRIVACY.md`, and as the base of the store texts: "Without a storage location everything stays in the browser; with one, your lists go, end-to-end encrypted by default, only to the place you set up. Nothing goes to the developer, no analytics."
- **`docs/PRIVACY.md` is the privacy policy**: what is stored where, what a storage location still sees despite the encryption, the diagnostic log, no account and no analytics, how to delete everything, and one justification per permission (with the single purpose for the Chrome Web Store).
- **Firefox: `required: ['none']`, `optional: ['browsingActivity']`.** Nothing is needed to use Tab-Bat; the lists reach a place outside the browser only when the user connects a WebDAV or Tab-Bat server (the local folder does not exist in Firefox). Tabs' addresses and titles are browsing activity. Not declared:
  - `websiteContent`: the text of pages for the search never leaves the device.
  - `authenticationInfo`: the WebDAV password and the server token go only to the server they belong to, as its login, not as data about the user.
  - `personalCommunications`: notes are the user's own notes on their tabs, stored with them.
- **The release checklist** asks that the manifest, the README, `docs/PRIVACY.md` and the stores' forms say the same.
- The page-text search stays in 1.0, off by default, local only, never for private windows; `docs/PRIVACY.md` says so plainly for the review.

## Rejected alternatives

- Keeping `required: ['none']` alone: matches what the developer receives (nothing), but not Mozilla's wording, under which handing data to a server outside the browser counts, whoever runs it.
- `browsingActivity` as required: would make every user consent to something only users of a storage location do, and would block installing for those who decline.
- Leaving the page-text search out of 1.0 to ease the review: it is useful, off by default and local; the justification says so.

## Consequences

- Open before the first upload to addons.mozilla.org: Firefox expects an optional data permission to be asked for before the data go out (`permissions.request` with `data_collection`). Connecting a WebDAV or Tab-Bat server in Firefox should ask for `browsingActivity` in the same click as the access to the address, and sync should not send while it is not granted. Not built yet, as it must be tried in a real Firefox; until then the declaration only states what happens.
- A new place that sends data outside the browser updates `docs/PRIVACY.md` and checks the Firefox declaration.
