import { noteStartEvent } from '@/lib/background/browser-start';
import { startAttach } from '@/lib/background/attach';
import { startSettingsSync } from '@/lib/background/settings-sync';
import { startTracker } from '@/lib/background/tracker';
import { followLanguageSetting, loadLanguageSetting } from '@/lib/language';
import { reopenAfterLocalUpdate, watchLocalBuild } from '@/lib/local-build';
import { rememberUpdate } from '@/lib/news';
import { autostartSetting, newsPendingSetting, setupPendingSetting } from '@/lib/settings';
import {
  closeRestoredTreeWindows,
  handleBoundsChanged,
  handleWindowRemoved,
  showTreeWindow,
} from '@/lib/tree-window';

/** Set once the service worker has handled the start of this browser session. */
const browserStartHandled = storage.defineItem<boolean>('session:browserStartHandled', {
  fallback: false,
});

export default defineBackground(() => {
  // How this run began, for the start's windows (browser-start.ts): first, before anything
  // that waits, so that the events are heard.
  browser.runtime.onStartup.addListener(() => noteStartEvent('startup'));
  // Notices and labels read the language when they are made, so applying it is enough.
  void loadLanguageSetting();
  followLanguageSetting({ reload: false });
  const tracker = startTracker();
  startAttach();
  startSettingsSync(() => undefined);

  // After installing: the setup in a few steps. After an update: what is new, once, when
  // the update reaches a new milestone (decision 0020); the browser names the version
  // updated from only in this event, so it is registered at once, also in a woken worker.
  browser.runtime.onInstalled.addListener(({ reason, previousVersion }) => {
    if (reason === 'install') {
      noteStartEvent('install');
      void setupPendingSetting.setValue(true);
    }
    if (reason === 'update') {
      const current = browser.runtime.getManifest().version;
      // ignore: not stored: this update shows no news; nothing else depends on it.
      void rememberUpdate(newsPendingSetting, previousVersion, current).catch(() => undefined);
    }
  });

  browser.action.onClicked.addListener(() => {
    void showTreeWindow();
  });

  // Opens the tree window when the browser starts, and after installing or updating (an
  // update closes the extension's pages). Without autostart, a tree window the browser
  // brought back with the last session is closed again. Session storage is empty in all
  // these cases. This autostart does not wait for runtime.onStartup: Chrome does not send it
  // to extensions loaded with --load-extension, like the test browser's. Opening and closing
  // windows at a browser start (above) does need it, or an install.
  void (async () => {
    if (await browserStartHandled.getValue()) return;
    await browserStartHandled.setValue(true);
    if (await autostartSetting.getValue()) await showTreeWindow();
    else await closeRestoredTreeWindows();
  })();

  // The local build for the everyday browser updates itself (npm run install:chrome or
  // install:firefox-dev), with the same backup before it as a store update, and brings the tree
  // window back afterwards.
  if (import.meta.env.MODE === 'everyday') {
    void reopenAfterLocalUpdate();
    watchLocalBuild(tracker.beforeUpdate);
  }

  browser.windows.onRemoved.addListener((windowId) => {
    void handleWindowRemoved(windowId);
  });

  // Firefox has no onBoundsChanged; there the tree page reports its own size and place.
  browser.windows.onBoundsChanged?.addListener((window) => {
    if (window.id !== undefined) void handleBoundsChanged(window.id);
  });
});
