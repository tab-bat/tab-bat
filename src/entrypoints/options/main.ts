import { mount } from 'svelte';
import App from './App.svelte';
import '../tree/app.css';
import './settings.css';
import { followThemeSetting } from '@/lib/theme';
import { locale, t } from '@/lib/i18n';
import { followLanguageSetting, loadLanguageSetting } from '@/lib/language';
import { followToolbarIconDrawing } from '@/lib/profile-page';
import { markedIcons, offscreenIcons, pixelsOf } from '@/lib/profile-icon';
import { ICON_SIZES, storedIconItem } from '@/lib/icon-mark';

followThemeSetting();
await loadLanguageSetting();
followLanguageSetting({ reload: true });
document.documentElement.lang = locale();
document.title = t.options.title;
// The toolbar icon with the letter, drawn here for the background, which draws no text: the
// profile is switched on and changed on this page.
followToolbarIconDrawing({
  read: () => storedIconItem.getValue(),
  draw: (mark) =>
    markedIcons(
      ICON_SIZES,
      mark,
      offscreenIcons((path) => browser.runtime.getURL(path), pixelsOf),
    ),
  write: (icon) => storedIconItem.setValue(icon),
});

const target = document.getElementById('app');
if (!target) {
  throw new Error('#app missing in options.html');
}

export default mount(App, { target });
