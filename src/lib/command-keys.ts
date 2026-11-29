import { setOwn } from './guards';

/**
 * The keys the browser has bound to Tab-Bat's commands, by command name, so that a hint
 * names the key that works here (the user may have changed it, or it is not set: '').
 */
export function commandKeys(
  all: readonly { name?: string; shortcut?: string }[],
): Record<string, string> {
  const keys: Record<string, string> = {};
  for (const command of all) {
    if (command.name) setOwn(keys, command.name, command.shortcut ?? '');
  }
  return keys;
}
