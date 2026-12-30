import { describe, expect, it } from 'vitest';
import { CONFIRMABLE, confirmed, isConfirmable, type FromViewMessage } from './messages';
import { MAIN_LIST } from './tree/types';

describe('asking before opening many tabs', () => {
  it('every request the background may ask about goes again, confirmed', () => {
    const requests: FromViewMessage[] = [
      { type: 'restore', nodeId: 'a' },
      { type: 'open-all-tabs', nodeId: 'a' },
      { type: 'open-private', nodeIds: ['a', 'b'] },
      { type: 'get-titles', nodeIds: ['a'], missing: true },
      { type: 'remote-open', machineId: 'm', tabs: [], asWindow: true },
      { type: 'move', nodeId: 'a', targetId: 'b', position: 'inside' },
      { type: 'move-to-target', nodeIds: ['a'], targetId: 'b' },
      { type: 'move-to-list', nodeIds: ['a'], listId: MAIN_LIST },
      { type: 'tab-to-target', token: 't', tabId: 1, targetId: 'a' },
      { type: 'link-add', token: 't', targetId: 'a' },
      { type: 'batch', label: 'x', messages: [] },
    ];
    expect(requests.map((r) => r.type)).toEqual([...CONFIRMABLE]);
    for (const request of requests) {
      expect(isConfirmable(request)).toBe(true);
      // The `confirmed` of a link is the yes to another question.
      const yes = request.type === 'link-add' ? { openMany: true } : { confirmed: true };
      if (isConfirmable(request)) expect(confirmed(request)).toEqual({ ...request, ...yes });
    }
    expect(isConfirmable({ type: 'delete', nodeId: 'a' })).toBe(false);
  });
});
