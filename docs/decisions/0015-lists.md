# 0015. Lists instead of computers and rooms

Status: accepted

## Context

Sync first meant one-way snapshots per computer ("other computers"), then shared "rooms" that only worked with the server. Both were awkward: one person wants the same lists on all their devices, and different lists for different contexts.

## Decision

- Tab-Bat manages the devices of one person. There is no sharing between people beyond exports, codes and invitations to private lists.
- The unit is the list: a named set of windows ("My list", "Work"), stored in every connected storage location. Each device chooses per list: active (in the tree), read only (shown at the bottom, updated) or not loaded (stored, out of the way). Lists can also be hidden on a device.
- Several lists can be active at once, each under its head in the tree. Every window belongs to one list. New windows go to the list of the window they come from, or to the list with the dot (default list).
- Dragging between active lists moves; from a read-only list it copies.
- Everything works with every kind of storage location, and without one; the server is only faster.
- The first list gets its own id and the device's name before it goes out the first time, so devices do not mix their first lists.

## Rejected alternatives

- A session switch that swaps all windows: too disruptive.
- Separate sync paths for the server and for files: one model for all (see 0016).

## Consequences

- Lists, their names and archive sizes travel; whether a list is active, collapsed or hidden is per device.
- Removing a list is a decision for all devices; see 0023.
