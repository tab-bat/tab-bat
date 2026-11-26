/**
 * The other devices' trees as one flat list of rows, for the virtual tree (Settings → Labs):
 * each device's head, its windows while the device is open, and a window's tabs while the
 * window is open. Pure; the component decides what is open and what a search leaves.
 */
import type { NodeId } from './types';

export type RemoteRowKind = 'machine' | 'window' | 'tab';

export type RemoteRow<W, T> =
  | { kind: 'machine'; key: string; machineId: string }
  | { kind: 'window'; key: string; machineId: string; window: W }
  | { kind: 'tab'; key: string; machineId: string; window: W; tab: T; last: boolean };

/** The key a device's head is opened by. */
export const machineKey = (machineId: string) => `m:${machineId}`;
/** The key a window of a device is opened by. */
export const remoteWindowKey = (machineId: string, windowId: NodeId) =>
  `w:${machineId}:${windowId}`;

/**
 * The rows from top to bottom. `windows` is undefined for a device whose windows are not
 * shown (closed, or its tree could not be read); `expanded` tells whether a window shows its
 * tabs (by its key).
 */
export function remoteRows<T extends { id: NodeId }, W extends { id: NodeId; tabs: readonly T[] }>(
  machines: readonly { machineId: string; windows: readonly W[] | undefined }[],
  expanded: (windowKey: string) => boolean,
): RemoteRow<W, T>[] {
  const rows: RemoteRow<W, T>[] = [];
  for (const { machineId, windows } of machines) {
    rows.push({ kind: 'machine', key: machineKey(machineId), machineId });
    for (const window of windows ?? []) {
      const key = remoteWindowKey(machineId, window.id);
      rows.push({ kind: 'window', key, machineId, window });
      if (!expanded(key)) continue;
      window.tabs.forEach((tab, index) =>
        rows.push({
          kind: 'tab',
          key: `t:${machineId}:${tab.id}`,
          machineId,
          window,
          tab,
          last: index === window.tabs.length - 1,
        }),
      );
    }
  }
  return rows;
}

/** About how tall each kind of row is before one is measured. */
export const REMOTE_GUESS: Record<RemoteRowKind, number> = { machine: 28, window: 26, tab: 26 };
