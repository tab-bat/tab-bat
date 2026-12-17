/**
 * Whether a tab's title only shows its address: what the browser puts in place of a title a
 * page has not brought (yet). Chrome writes the address without `http://`, without the slash
 * after a bare host and with escapes decoded, and only the file's name for a `file:` address;
 * Firefox writes the address as it is.
 */
export function isAddressTitle(title: string, url: string): boolean {
  if (!title || !url) return false;
  const forms = new Set<string>();
  const withoutScheme = url.replace(/^[a-z][a-z\d+.-]*:\/\//i, '');
  for (const form of [url, withoutScheme]) {
    forms.add(form);
    forms.add(form.replace(/\/$/, ''));
  }
  if (/^file:/i.test(url)) forms.add(url.replace(/[?#].*$/, '').replace(/^.*\//, ''));
  for (const form of [...forms]) forms.add(decoded(form));
  return forms.has(title) || forms.has(decoded(title));
}

/** Decodes percent escapes where they are valid; the text as it is where not. */
function decoded(text: string): string {
  try {
    return decodeURI(text);
  } catch {
    // ignore: a broken escape is compared as it is.
    return text;
  }
}
