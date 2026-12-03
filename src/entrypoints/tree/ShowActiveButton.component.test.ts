/**
 * The toolbar button "Show the active tab in the tree": a plain click shows the active tab
 * once, Shift+click, Shift+Enter and Shift+Space switch following it on or off, and the
 * button says whether the tree follows. It is a plain button, not a toggle: its plain
 * activation switches nothing, so it has no aria-pressed; its name says while the tree
 * follows, and a switch is said in a status.
 */
import { fireEvent, render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { connectedView } from '@/test/view';
import ShowActiveButton from './ShowActiveButton.svelte';

function show(following = false) {
  const view = connectedView(new Map());
  view.client.followActive = following;
  render(ShowActiveButton, { client: view.client });
  return {
    ...view,
    button: screen.getByRole('button', { name: /^Show active tab/ }),
    status: screen.getByRole('status'),
  };
}

const FOLLOWING = 'Show active tab; the tree follows it';

describe('the button "Show the active tab in the tree"', () => {
  beforeEach(() => {
    fakeBrowser.reset();
    localStorage.clear();
  });

  it('a plain click shows the active tab once and leaves following as it is', async () => {
    const { client, sent, button } = show();
    await fireEvent.click(button);
    expect(sent).toEqual([{ type: 'reveal-active' }]);
    expect(client.followActive).toBe(false);
    // Not a toggle: nothing says "not pressed" for an activation that switches nothing.
    expect(button.hasAttribute('aria-pressed')).toBe(false);
    expect(button.getAttribute('aria-label')).toBe('Show active tab');
  });

  it('Shift+click switches following on, and again off; the name and a status say it', async () => {
    const { client, sent, button, status } = show();
    expect(status.textContent).toBe('');
    await fireEvent.click(button, { shiftKey: true });
    expect(client.followActive).toBe(true);
    // Switching on shows the active tab at once, as the ⋯ menu does.
    expect(sent).toEqual([{ type: 'reveal-active' }]);
    await tick();
    expect(button.getAttribute('aria-label')).toBe(FOLLOWING);
    expect(button.classList.contains('following')).toBe(true);
    expect(status.textContent).toBe('The tree follows the active tab');

    await fireEvent.click(button, { shiftKey: true });
    expect(client.followActive).toBe(false);
    expect(sent).toHaveLength(1);
    await tick();
    expect(button.getAttribute('aria-label')).toBe('Show active tab');
    expect(button.classList.contains('following')).toBe(false);
    expect(status.textContent).toBe('The tree no longer follows the active tab');
  });

  it('shows the setting as it is when it opens, without saying anything', () => {
    const { button, status } = show(true);
    expect(button.getAttribute('aria-label')).toBe(FOLLOWING);
    expect(button.hasAttribute('aria-pressed')).toBe(false);
    expect(status.textContent).toBe('');
  });

  it.each([
    ['Shift+Enter', 'Enter'],
    ['Shift+Space', ' '],
  ])('%s switches following, without the click the key would make', async (_, key) => {
    const { client, button } = show();
    const down = new KeyboardEvent('keydown', {
      key,
      shiftKey: true,
      cancelable: true,
      bubbles: true,
    });
    button.dispatchEvent(down);
    expect(down.defaultPrevented).toBe(true);
    expect(client.followActive).toBe(true);
    const up = new KeyboardEvent('keyup', { key, shiftKey: true, cancelable: true, bubbles: true });
    button.dispatchEvent(up);
    expect(up.defaultPrevented).toBe(true);
    await tick();
    expect(button.getAttribute('aria-label')).toBe(FOLLOWING);
  });

  it('a held Shift+Enter switches once', () => {
    const { client, button } = show();
    button.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true }),
    );
    button.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, repeat: true, bubbles: true }),
    );
    expect(client.followActive).toBe(true);
  });

  it('Enter, Space and other keys are left to the browser', () => {
    const { client, button } = show();
    for (const init of [{ key: 'Enter' }, { key: ' ' }, { key: 'a', shiftKey: true }]) {
      const down = new KeyboardEvent('keydown', { ...init, cancelable: true, bubbles: true });
      button.dispatchEvent(down);
      expect(down.defaultPrevented).toBe(false);
      const up = new KeyboardEvent('keyup', { ...init, cancelable: true, bubbles: true });
      button.dispatchEvent(up);
      expect(up.defaultPrevented).toBe(false);
    }
    expect(client.followActive).toBe(false);
  });

  it('Shift+mousedown does not select text; a plain one is left alone', () => {
    const { button } = show();
    const shifted = new MouseEvent('mousedown', {
      shiftKey: true,
      cancelable: true,
      bubbles: true,
    });
    button.dispatchEvent(shifted);
    expect(shifted.defaultPrevented).toBe(true);
    const plain = new MouseEvent('mousedown', { cancelable: true, bubbles: true });
    button.dispatchEvent(plain);
    expect(plain.defaultPrevented).toBe(false);
  });

  it('says in its tooltip what Shift+click does, and names the keys', () => {
    const { button } = show();
    expect(button.title).toContain('Shift+click');
    expect(button.getAttribute('aria-keyshortcuts')).toBe('Shift+Enter Shift+Space');
  });
});
