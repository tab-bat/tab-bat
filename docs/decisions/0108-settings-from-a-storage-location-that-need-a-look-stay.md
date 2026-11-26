# 0108. Settings from a storage location that would need a look are not taken in unasked

Status: accepted; adds to [0080](0080-settings-sync-only-through-storage-locations.md) and [0026](0026-settings.md)

## Context

Settings from a file or a setup code are shown before they are taken over, with a mark on the changes that lose data, drop a question, suggest deleting sooner or start keeping the text of pages. The same settings arriving through a storage location (settings sync switched on) went straight into storage. Whoever holds the storage key could so set "private windows: discard without asking" or "never ask before opening many tabs" on every device, with a time of "now" that wins over what the user chose there. Nobody is in front of a sync round to see a warning.

## Decision

- A change from a storage location that a settings file would be marked for (`changeWarning`: loses, asks less, cleans up sooner, reads pages) is not taken in. The setting stays as it is on this device until it is changed here.
- The other direction (asking again, keeping more, cleaning up later, no page text) and all other settings sync as before: per setting, the one changed last wins.
- The device does not write its older value back over the newer one in the storage location: the other devices keep what they have.
- The settings page says so next to the switch.

## Rejected alternatives

- Taking them in with a notice and Undo: the question is dropped, or the backups are pruned, before anybody reads the notice; and a notice per device and round for a value the user set on purpose elsewhere is noise.
- Leaving it as it was and saying so: checklist item 8 asks that someone who holds only the storage key can at most add; dropping the question before a private window's tabs are discarded is not adding.
- Taking these settings out of the sync altogether: the harmless direction is what a user wants to carry along, and it stays.

## Consequences

- A user who lowers such a setting on one device on purpose sets it on the others by hand; the two devices then hold the same value and nothing more happens.
- Until then the devices differ in that setting, without a notice. A notice ("another device changed … here it stays") can be added without changing this decision.
- A new setting that gets a warning in `changeWarning` is held back from a storage location by the same rule, without further code.
