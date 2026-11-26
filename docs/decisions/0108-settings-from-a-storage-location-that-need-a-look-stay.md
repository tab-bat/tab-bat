# 0108. Settings from a storage location that would need a look are not taken in unasked

Status: accepted, extended (changes that are held back wait for the user, see below); adds to [0080](0080-settings-sync-only-through-storage-locations.md) and [0026](0026-settings.md)

## Context

Settings from a file or a setup code are shown before they are taken over, with a mark on the changes that lose data, drop a question, suggest deleting sooner or start keeping the text of pages. The same settings arriving through a storage location (settings sync switched on) went straight into storage. Whoever holds the storage key could so set "private windows: discard without asking" or "never ask before opening many tabs" on every device, with a time of "now" that wins over what the user chose there. Nobody is in front of a sync round to see a warning.

## Decision

- A change from a storage location that a settings file would be marked for (`changeWarning`: loses, asks less, cleans up sooner, reads pages) is not taken in. The setting stays as it is on this device until it is changed here.
- The other direction (asking again, keeping more, cleaning up later, no page text) and all other settings sync as before: per setting, the one changed last wins.
- The device does not write its older value back over the newer one in the storage location: the other devices keep what they have.
- The settings page says so next to the switch.
- Extended: a change held back waits for the user. It is kept on this device (local storage, `settingsWaiting`: the value, its time and the name of the device it came from; settings only, nothing of a private window), the tree shows a notice, and the settings page shows it under "Settings from another device wait for you" with the same preview and marks as a settings file. "Take over" applies it with its time, as the round would have; "Keep mine" records the refusal (`settingsRefused`: the time of the value refused), so that the same value is not offered again, and a later change from elsewhere is. Both are per change or for all. A newer change replaces one waiting; a change waiting goes once the setting is changed here, the value is in effect here, or it was refused. Each device writes its name along with its changes in the settings file, only to show where a change came from.

## Rejected alternatives

- "Keep mine" stamping this device's value as changed now, so that it wins: it would go out to the other devices and undo there, unasked, what the user set there on purpose. Recording the refusal leaves the other devices as they are.
- Taking them in with a notice and Undo: the question is dropped, or the backups are pruned, before anybody reads the notice; and a notice per device and round for a value the user set on purpose elsewhere is noise.
- Leaving it as it was and saying so: checklist item 8 asks that someone who holds only the storage key can at most add; dropping the question before a private window's tabs are discarded is not adding.
- Taking these settings out of the sync altogether: the harmless direction is what a user wants to carry along, and it stays.

## Consequences

- A user who lowers such a setting on one device on purpose sets it on the others by hand; the two devices then hold the same value and nothing more happens.
- Until then the devices differ in that setting; the notice and the section on the settings page say so, and taking it over is one click.
- Someone who holds only the storage key can put a change into the list of those waiting, never take it in: it needs a click of the user, after the same preview a settings file gets.
- A new setting that gets a warning in `changeWarning` is held back from a storage location by the same rule, without further code.
