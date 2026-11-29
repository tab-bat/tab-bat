import { describe, expect, it } from 'vitest';
import { machineKey, remoteRows, remoteWindowKey } from './remote-rows';

const window = (id: string, tabs: string[]) => ({ id, tabs: tabs.map((tab) => ({ id: tab })) });

describe('the rows of the other devices’ trees', () => {
  it('lists each device’s head, its windows when open, and a window’s tabs when open', () => {
    const rows = remoteRows(
      [
        { machineId: 'a', windows: [window('w1', ['t1', 't2']), window('w2', ['t3'])] },
        { machineId: 'b', windows: undefined },
      ],
      (key) => key === remoteWindowKey('a', 'w1'),
    );
    expect(rows.map((row) => row.key)).toEqual([
      machineKey('a'),
      'w:a:w1',
      't:a:t1',
      't:a:t2',
      'w:a:w2',
      machineKey('b'),
    ]);
    expect(rows.map((row) => row.kind)).toEqual([
      'machine',
      'window',
      'tab',
      'tab',
      'window',
      'machine',
    ]);
    // The line of the tabs ends at the last one.
    expect(rows.flatMap((row) => (row.kind === 'tab' ? [row.last] : []))).toEqual([false, true]);
  });

  it('keys tabs of different devices apart', () => {
    const rows = remoteRows(
      [
        { machineId: 'a', windows: [window('w', ['t'])] },
        { machineId: 'b', windows: [window('w', ['t'])] },
      ],
      () => true,
    );
    expect(new Set(rows.map((row) => row.key)).size).toBe(rows.length);
  });
});
