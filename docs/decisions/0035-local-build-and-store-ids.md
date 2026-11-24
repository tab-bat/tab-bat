# 0035. The local build and the store version have different ids

Status: accepted

## Context

Developers run a local build in their everyday Chrome with a fixed id; the Chrome Web Store gives its own id. Data belongs to the id.

## Decision

- The local build keeps its own fixed id; it is not given the store's key.
- Moving to the store version is export and import (or connecting the same storage location), described in the README, then removing the local build.
- Firefox uses the same id everywhere.

## Rejected alternatives

- The store's key for local builds: the id exists only after the first upload, both could not run side by side, and removing one would delete the data.

## Consequences

- During a move both builds track the same windows until the local one is removed.
