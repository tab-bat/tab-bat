/**
 * Whether a key press belongs to an input method (IME) that is composing a word: Enter
 * picks the candidate, Escape drops it, the arrows walk the candidates. Such a key is the
 * input method's, never a shortcut of Tab-Bat's. The one place for this rule: every key
 * handler that acts on Enter, Escape or an arrow where text can be typed asks here first.
 *
 * `keyCode` 229 as well: Safari reports the Enter that ends a composition after the
 * composition's end (`isComposing` false already), and marks it only this way.
 */
export function composing(event: Pick<KeyboardEvent, 'isComposing' | 'keyCode'>): boolean {
  return event.isComposing || event.keyCode === 229;
}
