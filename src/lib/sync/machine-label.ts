import { own } from '../guards';
/**
 * How another computer is shown: its name with its browser, since several browsers
 * on one computer may share a name ("Desktop · Firefox"); the start of its id only when
 * name and browser are the same too (a reinstall).
 */
export interface LabelledMachine {
  name: string;
  browser: string;
  /** Its folder or id. */
  id: string;
}

export function machineLabel(machine: LabelledMachine, all: readonly LabelledMachine[]): string {
  const withBrowser =
    machine.browser && !machine.name.toLowerCase().includes(machine.browser.toLowerCase())
      ? `${machine.name} · ${machine.browser}`
      : machine.name;
  const twins = all.filter(
    (other) => other.name === machine.name && other.browser === machine.browser,
  ).length;
  return twins > 1 ? `${withBrowser} (${machine.id.slice(0, 4)})` : withBrowser;
}

/**
 * The name of a computer nobody named: its operating system, as browsers do not tell
 * extensions the computer's own name. `os` as `runtime.getPlatformInfo()` gives it.
 */
export function defaultMachineName(os: string | undefined, browser: string): string {
  const names: Record<string, string> = {
    win: 'Windows',
    mac: 'Mac',
    linux: 'Linux',
    cros: 'ChromeOS',
    android: 'Android',
    openbsd: 'OpenBSD',
    fuchsia: 'Fuchsia',
  };
  return (os && own(names, os)) || browser;
}

/** The browser Tab-Bat runs in, as shown to the other computers. */
export function browserName(agent = navigator.userAgent): string {
  if (/Edg\//.test(agent)) return 'Edge';
  if (/Firefox\//.test(agent)) return 'Firefox';
  if (/OPR\//.test(agent)) return 'Opera';
  if ((navigator as { brave?: unknown }).brave) return 'Brave';
  return 'Chrome';
}
