import { describe, expect, it } from 'vitest';
import { CONFIRMABLE, confirmed, isConfirmable, type FromViewMessage } from './messages';

describe('asking before opening many tabs', () => {
  it('every request the background may ask about goes again, confirmed', () => {
    const requests: FromViewMessage[] = [
      { type: 'restore', nodeId: 'a' },
      { type: 'open-all-tabs', nodeId: 'a' },
      { type: 'open-private', nodeIds: ['a', 'b'] },
      { type: 'get-titles', nodeIds: ['a'], missing: true },
      { type: 'tab-to-target', token: 't', tabId: 1, targetId: 'a' },
      { type: 'batch', label: 'x', messages: [] },
    ];
    expect(requests.map((r) => r.type)).toEqual([...CONFIRMABLE]);
    for (const request of requests) {
      expect(isConfirmable(request)).toBe(true);
      if (isConfirmable(request))
        expect(confirmed(request)).toEqual({ ...request, confirmed: true });
    }
    expect(isConfirmable({ type: 'delete', nodeId: 'a' })).toBe(false);
  });
});
