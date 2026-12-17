import { onDestroy } from 'svelte';

/**
 * Calls back when a setting changes, for as long as the component is there. The parts of a
 * section come and go with it (folded open and shut, and at every search across the settings):
 * a plain `watch` would go on for each of them until the page is closed.
 */
export function follow<T>(
  setting: { watch: (onChange: (value: T) => void) => () => void },
  onChange: (value: T) => void,
): void {
  onDestroy(setting.watch(onChange));
}
