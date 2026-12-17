import { readSettings } from '@/entrypoints/options/search/read-settings';

/** All texts the search across the settings would read from what a test has on the page now. */
export function searchedTexts(): string {
  const page = document.createElement('div');
  page.dataset.page = 'data';
  page.innerHTML = '<h2 class="page-title">Page</h2>';
  page.append(document.body.cloneNode(true));
  const root = document.createElement('div');
  root.append(page);
  return readSettings(root)
    .flatMap(({ label, details, place }) => [label, ...details, ...place])
    .join('\n');
}
