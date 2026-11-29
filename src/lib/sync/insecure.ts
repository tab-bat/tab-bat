/**
 * Whether an address of a storage or server goes unencrypted over a network that others
 * may read: `http:` to anywhere but this computer or the home network. The password
 * or token goes along in plain text then, and without a key the data too.
 */
export function insecureUrl(url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    // ignore: not an address: refused where it is used.
    return false;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'ws:') return false;
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.localhost') || host === '::1') return false;
  // Names only the home network knows.
  if (host.endsWith('.local') || host.endsWith('.lan') || host.endsWith('.home.arpa')) return false;
  if (!host.includes('.') && !host.includes(':')) return false;
  const ip = /^(\d+)\.(\d+)\.\d+\.\d+$/.exec(host);
  if (ip) {
    const [a, b] = [Number(ip[1]), Number(ip[2])];
    return !(
      a === 127 ||
      a === 10 ||
      (a === 192 && b === 168) ||
      (a === 172 && b >= 16 && b <= 31)
    );
  }
  // IPv6 in the home network (fc00::/7, fe80::/10).
  if (/^(f[cd][0-9a-f]{2}|fe[89ab][0-9a-f]):/.test(host)) return false;
  return true;
}
