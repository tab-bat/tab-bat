import { mount } from 'svelte';
import App from './App.svelte';
import LinkWindow from './LinkWindow.svelte';
import '../tree/app.css';
import { followThemeSetting } from '@/lib/theme';
import { addTexts, locale, t } from '@/lib/i18n';
import { followLanguageSetting, loadLanguageSetting } from '@/lib/language';

// The quick list as the popup of the toolbar button; with `?link=`, Tab-Bat's small window for
// a link from the browser's menu ("Add link to"), with `&page=1` for a page ("Add this page to"),
// with `&move=1` for a tab to move ("Move this tab to").
followThemeSetting();
await loadLanguageSetting();
followLanguageSetting({ reload: true });
document.documentElement.lang = locale();
const search = new URLSearchParams(location.search);
const token = search.get('link');
const menu = search.get('page') === '1' ? 'page' : search.get('move') === '1' ? 'move' : 'link';
document.title = token === null ? t.quickList.title : addTexts(menu).windowTitle;

const target = document.getElementById('app');
if (!target) {
  throw new Error('#app missing in quicklist.html');
}

export default token === null
  ? mount(App, { target })
  : mount(LinkWindow, { target, props: { token, menu } });
