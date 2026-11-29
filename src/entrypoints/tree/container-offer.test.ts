import { describe, expect, it, vi } from 'vitest';
import { t } from '@/lib/i18n';
import { TestTree } from '@/lib/tree/test-tree';
import type { NodeId, TreeNode } from '@/lib/tree/types';
import {
  ContainerOffer,
  type ContainerOfferDeps,
  type ContainerOfferView,
} from './container-offer';

type Shown = Parameters<ContainerOfferView['showNotice']>;

/** A tree with one tab, in a container or not. */
function nodes(container?: string): ReadonlyMap<NodeId, TreeNode> {
  const tree = new TestTree();
  tree.window('w', { chromeWindowId: 1 });
  tree.tab('a', 'w', { chromeTabId: 10, ...(container ? { container } : {}) });
  return tree.nodes;
}

/** A view that keeps the notices it was given; the last one is its notice. */
function view(tree = nodes('firefox-container-1'), notice?: string) {
  const shown: Shown[] = [];
  const v: Omit<ContainerOfferView, 'notice'> & { notice: string | undefined; shown: Shown[] } = {
    nodes: tree,
    notice,
    shown,
    showNotice: (...args) => {
      shown.push(args);
      v.notice = args[0];
    },
  };
  return v;
}

/** The browser and the stored answer, with what was asked of them. */
function deps({
  firefox = true,
  answered = false,
  on = false,
  grant = true,
  failRead = false,
}: {
  firefox?: boolean;
  answered?: boolean;
  on?: boolean;
  grant?: boolean | 'fail';
  failRead?: boolean;
} = {}) {
  const calls: string[] = [];
  const stored = { answered };
  const d: ContainerOfferDeps = {
    firefox,
    permissions: {
      contains: () => (failRead ? Promise.reject(new Error('no')) : Promise.resolve(on)),
      request: () => {
        calls.push('request');
        return grant === 'fail' ? Promise.reject(new Error('no')) : Promise.resolve(grant);
      },
    },
    answered: {
      getValue: () => Promise.resolve(stored.answered),
      setValue: (value) => {
        calls.push(`answered:${value}`);
        stored.answered = value;
        return Promise.resolve();
      },
    },
  };
  return { d, calls, stored };
}

describe('the offer to open saved tabs in their containers', () => {
  it('is made once when tabs are in containers, the switch off and never answered', async () => {
    const { d } = deps();
    const offer = new ContainerOffer(d);
    const v = view();
    await offer.check(v);
    expect(v.shown.map(([message]) => message)).toEqual([t.tree.containersOffer]);
    expect(v.shown[0]![1].action?.label).toBe(t.tree.containersOfferOn);
    // Not twice in one view.
    v.notice = undefined;
    await offer.check(v);
    expect(v.shown).toHaveLength(1);
  });

  it('is not made without tabs in containers, outside Firefox, switched on or answered', async () => {
    for (const [d, tree] of [
      [deps().d, nodes()],
      [deps().d, nodes('firefox-default')],
      [deps({ firefox: false }).d, nodes('firefox-container-1')],
      [deps({ on: true }).d, nodes('firefox-container-1')],
      [deps({ answered: true }).d, nodes('firefox-container-1')],
      // Unknown whether it was answered: not asked.
      [deps({ failRead: true }).d, nodes('firefox-container-1')],
    ] as const) {
      const v = view(tree);
      await new ContainerOffer(d).check(v);
      expect(v.shown).toEqual([]);
    }
  });

  it('waits while another notice shows, and comes when it is gone', async () => {
    const { d } = deps();
    const offer = new ContainerOffer(d);
    const v = view(nodes('firefox-container-2'), 'Something else');
    await offer.check(v);
    expect(v.shown).toEqual([]);
    v.notice = undefined;
    await offer.check(v);
    expect(v.shown.map(([message]) => message)).toEqual([t.tree.containersOffer]);
  });

  it('one click asks for the permission, then remembers the answer', async () => {
    const { d, calls, stored } = deps();
    const v = view();
    await new ContainerOffer(d).check(v);
    v.shown[0]![1].action!.run();
    // The request comes first, in the click itself.
    expect(calls).toEqual(['request']);
    await vi.waitFor(() => expect(v.shown).toHaveLength(2));
    expect(calls).toEqual(['request', 'answered:true']);
    expect(stored.answered).toBe(true);
    expect(v.shown[1]).toEqual([t.tree.containersOn, { transient: true }]);
  });

  it('refused or failed: the switch stays off, the settings are named, no offer again', async () => {
    for (const grant of [false, 'fail'] as const) {
      const { d, stored } = deps({ grant });
      const v = view();
      await new ContainerOffer(d).check(v);
      v.shown[0]![1].action!.run();
      await vi.waitFor(() => expect(v.shown).toHaveLength(2));
      expect(v.shown[1]).toEqual([t.tree.containersNotOn, { transient: false }]);
      expect(stored.answered).toBe(true);
    }
  });

  it('closing the notice is "no": remembered, nothing asked of the browser', async () => {
    const { d, calls, stored } = deps();
    const v = view();
    await new ContainerOffer(d).check(v);
    v.shown[0]![1].onClose!();
    await vi.waitFor(() => expect(stored.answered).toBe(true));
    expect(calls).toEqual(['answered:true']);
    // The next view does not offer it.
    const next = view();
    await new ContainerOffer(d).check(next);
    expect(next.shown).toEqual([]);
  });

  it('another notice that came while it read the answer: offered the next time', async () => {
    const { d } = deps();
    const v = view();
    const offer = new ContainerOffer(d);
    const checking = offer.check(v);
    v.notice = 'Came meanwhile';
    await checking;
    expect(v.shown).toEqual([]);
    v.notice = undefined;
    await offer.check(v);
    expect(v.shown).toHaveLength(1);
  });
});
