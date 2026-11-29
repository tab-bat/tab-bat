/**
 * The help as it is shown: no part about experiments while there are none, and the side
 * panel named for the browser it runs in.
 */
import { render } from '@testing-library/svelte';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { t } from '@/lib/i18n';
import type { HelpPart } from '@/lib/i18n/messages/help';
import { LAB_IDS } from '@/lib/labs';
import Help from './Help.svelte';
import type { TreeClient } from './tree-client.svelte';

const text = (parts: HelpPart[]) =>
  parts.map((part) => (typeof part === 'string' ? part : Object.values(part)[0])).join('');

describe('the help', () => {
  beforeEach(() => {
    fakeBrowser.reset();
    // The typing knows only the callback form of getAll.
    vi.spyOn(fakeBrowser.commands, 'getAll').mockResolvedValue([] as never);
  });

  const client = { clickMode: 'double' } as TreeClient;

  it('shows no Labs, neither in the contents nor as a part, while there is no experiment', () => {
    expect(LAB_IDS).toEqual([]);
    const { container } = render(Help, { client });
    expect(container.querySelector('#help-labs')).toBeNull();
    const links = [...container.querySelectorAll('nav a')].map((a) => a.textContent?.trim());
    expect(links).toContain(t.help.bugsHeading);
    expect(links).not.toContain(t.help.labsHeading);
  });

  it('names the side panel and docking in Chrome, the sidebar without docking in Firefox', () => {
    const { container } = render(Help, { client });
    expect(container.textContent).toContain(text(t.help.sidePanelItem(false)));
    const firefox = text(t.help.sidePanelItem(true));
    expect(firefox).toContain('“In the sidebar”');
    expect(firefox).not.toMatch(/side panel|Docking/);
  });
});
