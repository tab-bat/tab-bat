/**
 * The focus after an action that removed or disabled its own control goes to the status
 * line, not to the start of the page; a focus elsewhere stays.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { focusIfLost } from './focus';

function page() {
  document.body.innerHTML =
    '<button id="action">Act</button><button id="other">Other</button><p id="said" tabindex="-1"></p>';
  const get = (id: string) => document.getElementById(id) as HTMLElement;
  return { action: get('action'), other: get('other'), said: get('said') };
}

describe('focus after an action', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('the control went away: to the status line', () => {
    const { action, said } = page();
    action.focus();
    action.remove();
    focusIfLost(said);
    expect(document.activeElement).toBe(said);
  });

  it('the control is disabled now: to the status line', () => {
    const { action, said } = page();
    action.focus();
    (action as HTMLButtonElement).disabled = true;
    focusIfLost(said);
    expect(document.activeElement).toBe(said);
  });

  it('the focus is on something else that can hold it: stays there', () => {
    const { other, said } = page();
    other.focus();
    focusIfLost(said);
    expect(document.activeElement).toBe(other);
  });

  it('nothing to go to: nothing happens', () => {
    const { action } = page();
    action.focus();
    action.remove();
    expect(() => focusIfLost(undefined)).not.toThrow();
  });
});
