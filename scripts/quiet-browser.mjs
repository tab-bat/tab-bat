// The browsers of the tests stay off the internet: no background networking of a new profile
// (component updates, lists, checks for a connection), and no real DNS lookups. Every name
// counts as unknown, as `*.example.com` and `.invalid` are on the internet too: such a page
// fails to load, it does not land on a server of this machine. Pages that shall load come from
// 127.0.0.1 (`pageServer` in tests/browser/lib.mjs). The scripts that take pictures use the
// switches too; the store pictures look up names, as they show the icons of real sites.

/**
 * Switches for Chrome started without Puppeteer's own (`ignoreDefaultArgs: true`). No
 * `--disable-features` among them: Chrome takes only the last one, and a test may pass its own.
 */
export const QUIET_CHROME = [
  '--disable-background-networking',
  '--disable-component-update',
  '--disable-domain-reliability',
  '--disable-quic',
  '--disable-sync',
  '--metrics-recording-only',
  '--no-pings',
];

/** Chrome looks up no name: every one is unknown. */
export const NO_LOOKUPS = '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1';

/** Both for Firefox, as prefs, beside those Puppeteer sets for a test profile. */
export const QUIET_FIREFOX = {
  'network.dns.disabled': true,
  'network.trr.mode': 5,
  'network.http.http3.enable': false,
  'network.captive-portal-service.enabled': false,
  'network.connectivity-service.enabled': false,
  'browser.region.network.url': '',
  'dom.push.connection.enabled': false,
};
