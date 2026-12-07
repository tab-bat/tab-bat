import { mount } from 'svelte';
import App from './App.svelte';
import './app.css';
import { appVersion } from '@/lib/version';
import { locale } from '@/lib/i18n';
import { followLanguageSetting, loadLanguageSetting } from '@/lib/language';
import { followThemeSetting } from '@/lib/theme';
import { handleBoundsChanged } from '@/lib/tree-window';
import { quietResizeLoop } from './resize-loop';

followThemeSetting();
quietResizeLoop(window);

// Firefox tells the background nothing about moved or resized windows, so the tree
// window remembers its own size and place: after resizing, and when it loses the focus.
if (!browser.windows.onBoundsChanged) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const remember = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      void browser.windows
        .getCurrent()
        .then((w) => (w.id === undefined ? undefined : handleBoundsChanged(w.id)));
    }, 500);
  };
  window.addEventListener('resize', remember);
  window.addEventListener('blur', remember);
}

const target = document.getElementById('app');
if (!target) {
  throw new Error('#app is missing in tree.html');
}

// The texts need the language setting, so the page waits for it.
await loadLanguageSetting();
followLanguageSetting({ reload: true });
document.documentElement.lang = locale();

// The version behind the name, in the window's title bar.
document.title = `Tab-Bat ${appVersion()}`;

export default mount(App, { target });
