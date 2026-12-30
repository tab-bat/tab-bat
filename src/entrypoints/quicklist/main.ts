import { mount } from 'svelte';
import App from './App.svelte';
import LinkWindow from './LinkWindow.svelte';
import '../tree/app.css';
import { followThemeSetting } from '@/lib/theme';
import { locale, t } from '@/lib/i18n';
import { followLanguageSetting, loadLanguageSetting } from '@/lib/language';

// The quick list as the popup of the toolbar button; with `?link=`, Tab-Bat's small window for
// a link from the browser's menu ("Add link to").
followThemeSetting();
await loadLanguageSetting();
followLanguageSetting({ reload: true });
document.documentElement.lang = locale();
const token = new URLSearchParams(location.search).get('link');
document.title = token === null ? t.quickList.title : t.linkMenu.windowTitle;

const target = document.getElementById('app');
if (!target) {
  throw new Error('#app missing in quicklist.html');
}

export default token === null
  ? mount(App, { target })
  : mount(LinkWindow, { target, props: { token } });
