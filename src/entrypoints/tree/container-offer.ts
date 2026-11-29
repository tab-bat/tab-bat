/**
 * Firefox: the offer, once, to open saved tabs in their container again. Made when the tree
 * holds tabs in containers while the switch is off and was never answered; one click switches
 * it on (the permission `cookies` is the switch, see `Containers.svelte`), closing the notice
 * is "no". Either answer is remembered on this device.
 */
import { t } from '@/lib/i18n';
import { isFirefox } from '@/lib/platform';
import { containerOfferAnsweredSetting } from '@/lib/settings';
import { hasContainerTabs } from '@/lib/tree/container';
import type { NodeId, TreeNode } from '@/lib/tree/types';
import type { Browser } from 'wxt/browser';

/** The permission that lets Firefox open a tab in a container. */
const CONTAINERS: Browser.permissions.Permissions = { permissions: ['cookies'] };

/** What the offer reads and uses; the browser's and the view's in the tree window. */
export interface ContainerOfferDeps {
  firefox: boolean;
  permissions: {
    contains: (permissions: Browser.permissions.Permissions) => Promise<boolean>;
    request: (permissions: Browser.permissions.Permissions) => Promise<boolean>;
  };
  answered: { getValue: () => Promise<boolean>; setValue: (value: boolean) => Promise<void> };
}

/** The part of the view the offer needs. */
export interface ContainerOfferView {
  readonly nodes: ReadonlyMap<NodeId, TreeNode>;
  readonly notice: string | undefined;
  showNotice: (
    message: string,
    options: {
      transient?: boolean;
      action?: { label: string; run: () => void };
      onClose?: () => void;
    },
  ) => void;
}

export class ContainerOffer {
  /** Asked once per view: after that, the stored answer decides (the next time). */
  private asked = false;

  constructor(
    private readonly deps: ContainerOfferDeps = {
      firefox: isFirefox,
      permissions: browser.permissions,
      answered: containerOfferAnsweredSetting,
    },
  ) {}

  /** Makes the offer if it is due; called whenever the tree changed. */
  async check(view: ContainerOfferView): Promise<void> {
    // Another notice showing is not covered: the offer waits until it is gone.
    if (this.asked || !this.deps.firefox || view.notice !== undefined) return;
    if (!hasContainerTabs(view.nodes.values())) return;
    this.asked = true;
    const [answered, on] = await Promise.all([
      this.deps.answered.getValue(),
      this.deps.permissions.contains(CONTAINERS),
      // ignore: unknown whether it was answered: no offer this time; the next view asks again.
    ]).catch((): [boolean, boolean] => [true, true]);
    if (answered || on || view.notice !== undefined) {
      // Another notice came meanwhile: the offer is made the next time.
      if (!answered && !on) this.asked = false;
      return;
    }
    view.showNotice(t.tree.containersOffer, {
      action: { label: t.tree.containersOfferOn, run: () => void this.switchOn(view) },
      onClose: () => void this.remember(),
    });
  }

  /** "Yes": asks for the permission in the click itself, then remembers the answer. */
  private async switchOn(view: ContainerOfferView): Promise<void> {
    // ignore: refused or failed: the switch stays off; the settings offer it again.
    const on = await this.deps.permissions.request(CONTAINERS).catch(() => false);
    // The answer is stored once the request is through (the work first, the marker last).
    await this.remember();
    view.showNotice(on ? t.tree.containersOn : t.tree.containersNotOn, { transient: on });
  }

  /** "No", or answered: not offered again on this device. */
  private async remember(): Promise<void> {
    // ignore: not stored: the offer may come once more in the next view.
    await this.deps.answered.setValue(true).catch(() => undefined);
  }
}
