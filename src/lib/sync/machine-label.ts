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

/** What a browser says about itself, as far as it tells extensions. */
export interface BrowserSignals {
  userAgent: string;
  /** `navigator.userAgentData.brands`: Chromium browsers name themselves there. */
  brands?: readonly { brand: string }[];
  /** Brave adds `navigator.brave`. */
  brave?: boolean;
}

function currentSignals(): BrowserSignals {
  const nav = navigator as Navigator & {
    brave?: unknown;
    userAgentData?: { brands?: readonly { brand: string }[] };
  };
  return { userAgent: nav.userAgent, brands: nav.userAgentData?.brands, brave: !!nav.brave };
}

/** Browsers that name themselves in the user agent; Vivaldi only in some versions. */
const AGENT_NAMES: [RegExp, string][] = [
  [/Edg\//, 'Edge'],
  [/Firefox\//, 'Firefox'],
  [/OPR\//, 'Opera'],
  [/Vivaldi\//, 'Vivaldi'],
  [/YaBrowser\//, 'Yandex'],
  [/SamsungBrowser\//, 'Samsung Internet'],
];

/** Brands every Chromium browser lists, and the made-up ones that keep sites from parsing. */
const GENERIC_BRAND = /^chromium$|not.?a.?brand/i;

/** At most this long: the name goes to the other devices. */
const MAX_NAME = 40;

/**
 * The browser Tab-Bat runs in, as shown to the other devices: a label only, never used to
 * decide what Tab-Bat does. Chromium browsers share Chrome's user agent; most of them say
 * their name among the brands, and a Chromium browser that names neither Chrome nor itself
 * (Vivaldi, for one) shows as "Chromium". Without any signal it is "Chrome".
 */
export function browserName(signals: BrowserSignals = currentSignals()): string {
  const fromAgent = AGENT_NAMES.find(([pattern]) => pattern.test(signals.userAgent));
  if (fromAgent) return fromAgent[1];
  if (signals.brave) return 'Brave';
  const brands = (signals.brands ?? [])
    .map(({ brand }) => (typeof brand === 'string' ? brand.trim() : ''))
    .filter(Boolean);
  if (brands.length === 0 || brands.some((brand) => /chrome/i.test(brand))) return 'Chrome';
  const named = brands.find((brand) => !GENERIC_BRAND.test(brand));
  return named ? named.slice(0, MAX_NAME) : 'Chromium';
}
