import { isFirefox } from '@/lib/platform';
import '../tree/app.css';
import { locale, t } from '@/lib/i18n';
import { followLanguageSetting, loadLanguageSetting } from '@/lib/language';
import { followThemeSetting } from '@/lib/theme';
import { ownOrigin, shownReason } from '@/lib/placeholder';
import './placeholder.css';

followThemeSetting();
await loadLanguageSetting();
followLanguageSetting({ reload: true });

const params = new URLSearchParams(location.search);
const url = params.get('url') ?? '';
const title = params.get('title') || url;
// Worked out from the address: this page's own parameters may come from a saved tab.
const reason = shownReason(url, params.get('reason'), ownOrigin());

const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

document.documentElement.lang = locale();
document.title = title;
element('title').textContent = title;
element('url').textContent = url;
// Chrome can be allowed to open local files; Firefox never lets extensions do that.
const fileSteps = reason === 'file-access' && !isFirefox;
// Pages Tab-Bat did not open by itself; one click opens them anyway.
const notOpened = reason === 'unsafe' || reason === 'browser-page';
element('reason').textContent =
  reason === 'unsafe'
    ? t.placeholder.unsafe
    : reason === 'browser-page'
      ? t.placeholder.browserPage
      : reason === 'blocked'
        ? t.placeholder.refused
        : fileSteps
          ? t.placeholder.fileAccess
          : t.placeholder.fileFirefox;
element('file-steps').hidden = !fileSteps;
element('open-settings').textContent = t.placeholder.openSettings;
element('allow-file-access').textContent = t.placeholder.allowFileAccess;
element('reopen').textContent = t.placeholder.reopen;
element('retry').textContent = notOpened ? t.placeholder.openAnyway : t.placeholder.retry;
element('copy').textContent = t.placeholder.copy;

element('open-settings').addEventListener('click', () => {
  void browser.tabs.create({ url: `chrome://extensions/?id=${browser.runtime.id}` });
});

element('retry').addEventListener('click', async () => {
  const tab = await browser.tabs.getCurrent();
  try {
    if (tab?.id === undefined) throw new Error('no tab');
    await browser.tabs.update(tab.id, { url });
  } catch {
    // ignore: refused or gone: said on the page.
    element('reason').textContent = t.placeholder.failedAgain;
  }
});

element('copy').addEventListener('click', () => {
  void navigator.clipboard.writeText(url);
});
