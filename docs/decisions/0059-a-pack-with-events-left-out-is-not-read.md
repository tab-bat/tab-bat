# 0059. A pack with events left out is not counted as read

Status: accepted; refines [0016](0016-event-log-hlc.md) ("dropped and logged") and [0039](0039-no-pack-passed-over.md)

## Context

A device left out the events of a pack that did not fit its checks (a newer version's, or damaged), took the rest in and moved its cursor past the pack. Its snapshots then claimed the pack, tidying up deleted it, and what was left out was gone for good, also for the devices that could have read it. 0016 said "dropped and logged", not "claimed".

## Decision

- The events of a pack that fit are taken in; the pack itself counts as read only when none was left out. Otherwise it waits like a pack that does not open: the cursor stays before it, the status says "cannot be read yet", and after `WAIT_AT_MOST_MS` the packs after it are taken in, the cursor still waiting.
- A snapshot with events left out fills no gap and is no start for a new device; what fits of it is taken in. For tidying up it counts as what it claims (it opened as itself).
- So no snapshot of a device claims what it left out, and tidying up keeps such a pack until every reader took it in whole.

## Rejected alternatives

- Keeping the events that do not fit in the state untouched, to pass them on: they come from outside and failed the checks that keep the state safe to save and to apply.
- Leaving the pack out entirely until a version that reads it: loses nothing either, but holds back the device's later changes that fit for up to two days.

## Consequences

- One event that no version can read (damaged, or made up by someone with the storage key) keeps the status at "cannot be read yet" and stops tidying up of that device's events until its device is removed; the same as a pack that does not open.
