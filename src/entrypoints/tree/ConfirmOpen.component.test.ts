/** The question before many tabs open at once: what it says for a move that waits for it. */
import { render } from '@testing-library/svelte';
import { tick } from 'svelte';
import { describe, expect, it } from 'vitest';
import { t } from '@/lib/i18n';
import type { ConfirmableMessage } from '@/lib/messages';
import { TestTree } from '@/lib/tree/test-tree';
import ConfirmOpen from './ConfirmOpen.svelte';
import { connectedView } from '@/test/view';

const move = { type: 'move', nodeId: 'a', targetId: 'w', position: 'inside' } as const;
const toTarget = { type: 'tab-to-target', token: 't', tabId: 1, targetId: 'w' } as const;
const restore = { type: 'restore', nodeId: 'w' } as const;

describe('the question before many tabs', () => {
  it.each<{ request: ConfirmableMessage; moves: boolean }>([
    { request: move, moves: true },
    { request: { type: 'batch', label: 'Move', messages: [move] }, moves: true },
    { request: toTarget, moves: true },
    { request: { ...toTarget, copy: true }, moves: false },
    { request: restore, moves: false },
    { request: { type: 'batch', label: 'Open', messages: [restore] }, moves: false },
  ])('$request.type: says that a move waits ($moves)', async ({ request, moves }) => {
    const { client } = connectedView(new TestTree().nodes);
    const view = render(ConfirmOpen, { client });
    client.confirmOpen = { count: 60, request };
    await tick();
    expect(view.container.textContent).toContain(t.dialogs.confirmOpenText);
    expect(view.container.textContent.includes(t.dialogs.confirmOpenMove)).toBe(moves);
  });
});
