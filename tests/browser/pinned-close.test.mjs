/* global chrome -- code run in the extension pages */
// Investigation: which events Chrome sends for a pinned tab when it or its window closes,
// and whether the saved window keeps the pin.
import { after, before, test } from 'node:test';
import {
  extensionCopy,
  launch,
  pageServer,
  removeTempDirs,
  settled,
  sleep,
  tempDir,
  waitFor,
} from './lib.mjs';

let pages;
let s;

before(async () => {
  pages = await pageServer();
  s = await launch({ profile: tempDir('profile'), extension: extensionCopy() });
});
after(async () => {
  await s?.close();
  await pages?.close();
  removeTempDirs();
});

async function watch() {
  await s.run(() => {
    if (!globalThis.ev) {
      chrome.tabs.onUpdated.addListener((id, info, tab) => {
        if ('pinned' in info)
          globalThis.ev.push(['updated', id, { pinned: info.pinned, w: tab.windowId }]);
      });
      chrome.tabs.onRemoved.addListener((id, info) =>
        globalThis.ev.push(['removed', id, { closing: info.isWindowClosing }]),
      );
      chrome.windows.onRemoved.addListener((id) => globalThis.ev.push(['window-removed', id]));
    }
    globalThis.ev = [];
  });
}
const events = () => s.run(() => globalThis.ev);

/** A window with `pinned` pinned tabs and `plain` unpinned ones. */
async function makeWindow(pinned, plain) {
  const urls = [];
  for (let i = 0; i < pinned + plain; i++) urls.push(pages.url(`p${i}`));
  const w = await s.run(
    async (urls, pinned) => {
      const w = await chrome.windows.create({ url: urls });
      const tabs = await chrome.tabs.query({ windowId: w.id });
      for (let i = 0; i < pinned; i++) await chrome.tabs.update(tabs[i].id, { pinned: true });
      return { id: w.id, tabs: (await chrome.tabs.query({ windowId: w.id })).map((t) => t.id) };
    },
    urls,
    pinned,
  );
  await settled(s, 15000);
  return w;
}

async function pinnedInTree(windowId) {
  const nodes = await s.nodes();
  const win = nodes.find((n) => n.type === 'window' && n.chromeWindowId === windowId);
  return win;
}

async function treeTabs(winNodeId) {
  const nodes = await s.nodes();
  const out = [];
  const walk = (id) => {
    for (const n of nodes.filter((x) => x.parentId === id)) {
      if (n.type === 'tab') out.push({ pinned: n.pinned, open: n.chromeTabId !== null });
      walk(n.id);
    }
  };
  walk(winNodeId);
  return out;
}

const cases = [
  ['windows.remove, 1 pinned only', 1, 0, 'window'],
  ['windows.remove, 1 pinned + 1', 1, 1, 'window'],
  ['windows.remove, 2 pinned only', 2, 0, 'window'],
  ['windows.remove, 2 pinned + 1', 2, 1, 'window'],
  ['tabs.remove of the only (pinned) tab', 1, 0, 'tab'],
  ['tabs.remove of all tabs, 1 pinned + 1', 1, 1, 'tabs'],
  ['tabs.remove of the pinned tab beside 1 other', 1, 1, 'pinned-tab'],
];

test('pinned tabs on close', { timeout: 300000 }, async (t) => {
  for (const [name, pinned, plain, how] of cases) {
    await t.test(name, async () => {
      const w = await makeWindow(pinned, plain);
      const winNode = await waitFor(() => pinnedInTree(w.id));
      // A name keeps the window as saved after the close.
      await s.send({ type: 'rename', nodeId: winNode.id, name: name });
      await sleep(500);
      await watch();
      if (how === 'window') await s.run((id) => chrome.windows.remove(id), w.id);
      else if (how === 'tab') await s.run((id) => chrome.tabs.remove(id), w.tabs[0]);
      else if (how === 'tabs') await s.run((ids) => chrome.tabs.remove(ids), w.tabs);
      else await s.run((id) => chrome.tabs.remove(id), w.tabs[0]);
      await sleep(3000);
      await settled(s, 15000);
      console.log(
        JSON.stringify({ name, events: await events(), tree: await treeTabs(winNode.id) }),
      );
      if (how === 'pinned-tab') await s.run((id) => chrome.windows.remove(id), w.id);
      await sleep(1000);
    });
  }
});
