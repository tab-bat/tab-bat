// Addresses outside this website. A store link set to null shows that store as "not yet"
// instead of a dead link (StoreButtons.astro), for a listing that is withdrawn or under review.
export const links = {
  source: 'https://github.com/tab-bat/tab-bat',
  issues: 'https://github.com/tab-bat/tab-bat/issues',
  server: 'https://github.com/tab-bat/tab-bat/blob/main/server/README.md',
  chromeWebStore:
    'https://chromewebstore.google.com/detail/tab-bat/ndoedkiidiahnjfdgijfabcjeccimnmk' as
      string | null,
  firefoxAddons: 'https://addons.mozilla.org/firefox/addon/tab-bat/' as string | null,
};
