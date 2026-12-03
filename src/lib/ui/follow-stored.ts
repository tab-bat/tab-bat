import { own, setOwn } from '../guards';
import { sameSetting } from '../portable-settings';

/**
 * A form's values after the stored ones changed elsewhere (another page, taking settings
 * over): each field the user has not changed since it was read (`shown` is still `before`)
 * takes the stored value; one being edited keeps what was typed.
 */
export function followStored<T extends object>(shown: T, before: T, stored: T): T {
  const from = shown as Record<string, unknown>;
  const was = before as Record<string, unknown>;
  const now = stored as Record<string, unknown>;
  const next: Record<string, unknown> = {};
  for (const key of new Set([...Object.keys(from), ...Object.keys(was), ...Object.keys(now)])) {
    const value = sameSetting(own(from, key), own(was, key)) ? own(now, key) : own(from, key);
    if (value !== undefined) setOwn(next, key, value);
  }
  return next as T;
}
