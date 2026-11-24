import { mount } from 'svelte';
import App from './App.svelte';
import '../tree/app.css';
import { followThemeSetting } from '@/lib/theme';
import { locale, t } from '@/lib/i18n';
import { followLanguageSetting, loadLanguageSetting } from '@/lib/language';

// The quick list as the popup of the toolbar button.
followThemeSetting();
await loadLanguageSetting();
followLanguageSetting({ reload: true });
document.documentElement.lang = locale();
document.title = t.quickList.title;

const target = document.getElementById('app');
if (!target) {
  throw new Error('#app missing in quicklist.html');
}

export default mount(App, { target });
