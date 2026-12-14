import { mount } from 'svelte';
import App from './App.svelte';
import './app.css';
import { appVersion } from '@/lib/version';
import { locale } from '@/lib/i18n';
import { followLanguageSetting, loadLanguageSetting } from '@/lib/language';
import { followThemeSetting } from '@/lib/theme';
import { handleBoundsChanged } from '@/lib/tree-window';
import { quietResizeLoop } from './resize-loop';
import { treeTitle } from '@/lib/profile';
import { followPageProfile, followToolbarIconDrawing } from '@/lib/profile-page';
import { dataUrlOf, markedIcons, offscreenIcons, pixelsOf } from '@/lib/profile-icon';
import { ICON_SIZES, iconPath, markOf, PAGE_ICON_SIZE, storedIconItem } from '@/lib/icon-mark';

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

// The version behind the name, in the window's title bar; between them this profile's name,
// when it is shown. Its letter and color go into the page's icon then.
document.title = treeTitle(appVersion(), undefined);
const pageIcon = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
followPageProfile({
  title: (profile) => treeTitle(appVersion(), profile),
  setTitle: (title) => (document.title = title),
  plainIcon: iconPath(PAGE_ICON_SIZE),
  setIcon: (href) => {
    if (pageIcon) pageIcon.href = href;
  },
  drawIcon: async (profile) =>
    (
      await markedIcons(
        [PAGE_ICON_SIZE],
        markOf(profile),
        offscreenIcons((path) => browser.runtime.getURL(path), dataUrlOf),
      )
    )[PAGE_ICON_SIZE] ?? iconPath(PAGE_ICON_SIZE),
});
// The toolbar icon with the letter, drawn here for the background, which draws no text.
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

export default mount(App, { target });
