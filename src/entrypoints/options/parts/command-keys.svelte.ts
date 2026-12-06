import { commandKeys } from '@/lib/command-keys';

/**
 * The keys bound to Tab-Bat's commands, for the hints on the settings page. Read again
 * when the page comes back to the front: the keys are changed on the browser's own page.
 * Undefined while not read (or where the browser has no commands).
 */
export const boundKeys = $state<{ keys: Record<string, string> | undefined }>({ keys: undefined });

function read(): void {
  void browser.commands
    ?.getAll()
    // A block, not an arrow that returns the assignment: its value would be the object as
    // given, not the state's proxy of it, which Svelte warns about (assignment_value_stale).
    .then((all) => {
      boundKeys.keys = commandKeys(all);
    })
    // ignore: not readable: the hints leave the keys out.
    .catch(() => undefined);
}

let started = false;

/** Starts reading the keys (once per page). */
export function readBoundKeys(): void {
  if (started) return;
  started = true;
  read();
  window.addEventListener('focus', read);
}
