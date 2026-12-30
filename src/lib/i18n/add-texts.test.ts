import { describe, expect, it } from 'vitest';
import { addTexts, t } from './index';

describe('the texts of what goes to a target', () => {
  it('name the link, the page or the tab', () => {
    expect(addTexts('link').targetGone).toBe(t.linkMenu.targetGone);
    expect(addTexts('page').askPrivateWindow).toBe(t.linkMenu.page.askPrivateWindow);
    expect(addTexts('move').targetGone).toBe(t.linkMenu.move.targetGone);
  });

  it('keep the texts that name none', () => {
    expect(addTexts('page').targetGone).toBe(t.linkMenu.targetGone);
  });
});
