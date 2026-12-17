// Flow: moving from the local build to the store version (README, "Moving from this build to
// the store version"). Two builds in ONE profile, as on the user's computer: the "everyday"
// build (built with the key, so a fixed id) holds the data; the store build (no key, another
// id) is installed next to it. The steps are the README's: write down the private list's key,
// save the settings as a file, export; then in the store build load the settings file and
// import the export (the real settings page and import dialog, files and all); check; remove
// the old build.
//
// Both builds are built here (`.output/chrome-mv3-everyday`, `.output/chrome-mv3`; set
// TAB_BAT_NO_BUILD=1 to use the ones that are there):
//   node --test tests/browser/move-to-store.test.mjs
// covers: src/lib/import/own-pages.ts, src/lib/backup.ts, src/lib/portable-settings.ts
// covers: src/entrypoints/tree/ImportDialog.svelte
// covers: src/entrypoints/options/parts/SettingsIn.svelte
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { cpSync, existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  ROOT,
  addExtension,
  backupOf,
  launch,
  pageServer,
  removeTempDirs,
  tempDir,
  waitFor,
} from './lib.mjs';

/** The id the key in wxt.config.ts gives the local build. */
const LOCAL_ID = 'agfddpneefbpngbacdleacpfbhfhdkch';

let pages;
const sessions = [];

const copyOf = (name) => {
  const from = join(ROOT, '.output', name);
  assert.ok(existsSync(join(from, 'manifest.json')), `built: ${name}`);
  const dir = join(tempDir('ext'), name);
  cpSync(from, dir, { recursive: true });
  return dir;
};

before(async () => {
  pages = await pageServer();
  if (!process.env.TAB_BAT_NO_BUILD) {
    execSync('npx wxt build -b chrome --mode everyday', { cwd: ROOT, stdio: 'ignore' });
    execSync('npx wxt build -b chrome', { cwd: ROOT, stdio: 'ignore' });
  }
});
after(async () => {
  for (const s of sessions) await s.close();
  await pages?.close();
  removeTempDirs();
});

/** Clicks the first visible button or label whose text is exactly `text` (headings repeat words). */
async function clickText(page, text, selector = 'button, label') {
  const clicked = await waitFor(() =>
    page.evaluate(
      (sel, wanted) => {
        const element = [...document.querySelectorAll(sel)].find(
          (e) => e.textContent.trim() === wanted && !e.disabled && e.offsetParent !== null,
        );
        element?.click();
        return Boolean(element);
      },
      selector,
      text,
    ),
  );
  assert.ok(clicked, `a button "${text}"`);
}

/** A new file in the download folder that starts with `prefix`, waited for. */
async function download(downloads, prefix, known) {
  const file = await waitFor(
    async () =>
      readdirSync(downloads).find(
        (f) => f.startsWith(prefix) && f.endsWith('.json') && !known.includes(f),
      ),
    { timeout: 15000, every: 200 },
  );
  assert.ok(file, `a download "${prefix}…"`);
  return join(downloads, file);
}

/** The saved structure of the tree by list, to compare between the builds. */
async function digest(s, mainName = 'main') {
  const nodes = await s.nodes();
  const lists = (await s.storage('lists')).lists ?? [];
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const listName = (id) =>
    id === undefined || id === 'main'
      ? mainName
      : (lists.find((l) => l.id === id)?.name ?? `(list ${id})`);
  const urlsBelow = (id) =>
    byId
      .get(id)
      .children.flatMap((c) =>
        byId.get(c).type === 'tab' ? [byId.get(c).url, ...urlsBelow(c)] : [],
      );
  const out = {};
  for (const id of byId.get('root').children) {
    const n = byId.get(id);
    // The browser's own start window is no data of this test.
    if (n.type === 'window' && !urlsBelow(id).some((u) => u.startsWith(pages.base))) continue;
    const entry =
      n.type === 'window'
        ? {
            window: n.name ?? null,
            tabs: urlsBelow(id),
            notes: n.children.flatMap((c) =>
              byId.get(c).type === 'note' ? [byId.get(c).text] : [],
            ),
            archived: n.archivedAt !== undefined,
          }
        : { [n.type]: n.text ?? null, color: n.color ?? null };
    (out[listName(n.listId)] ??= []).push(entry);
  }
  return out;
}

const tab = (id, name) => ({ id, url: pages.url(name) });

/** Windows, a note in one, a section and archived windows, in three lists (one private). */
function sampleBackup() {
  const data = backupOf([
    { id: 'wa', name: 'Alpha', tabs: [tab('a1', 'alpha-1'), tab('a2', 'alpha-2')] },
    {
      id: 'wb',
      name: 'Beta',
      tabs: [tab('b1', 'beta-1'), tab('b2', 'beta-2'), tab('b3', 'beta-3')],
    },
    { id: 'wc', name: 'Work window', listId: 'work', tabs: [tab('c1', 'work-1')] },
    {
      id: 'wd',
      name: 'Vault window',
      listId: 'vault',
      tabs: [tab('d1', 'vault-1'), tab('d2', 'vault-2')],
    },
    { id: 'we', name: undefined, tabs: [tab('e1', 'old-1')] },
    { id: 'wf', name: undefined, listId: 'work', tabs: [tab('f1', 'old-work-1')] },
  ]);
  const node = (id) => data.nodes.find((n) => n.id === id);
  // A note in Alpha, a section "Reading" (colored) in front of Beta.
  node('wa').children.push('na');
  data.nodes.push({
    id: 'na',
    type: 'note',
    text: 'A note in Alpha',
    children: [],
    parentId: 'wa',
  });
  data.nodes.push({
    id: 'sec',
    type: 'separator',
    text: 'Reading',
    color: 'blue',
    children: [],
    parentId: 'root',
  });
  const root = node('root');
  root.children.splice(root.children.indexOf('wb'), 0, 'sec');
  // The two unnamed ones were closed in the browser: they are in the archive.
  node('we').archivedAt = Date.now() - 60000;
  node('wf').archivedAt = Date.now() - 30000;
  data.lists = [
    { id: 'main', name: 'Home' },
    { id: 'work', name: 'Work' },
    { id: 'vault', name: 'Vault', private: true },
  ];
  return data;
}

/** Settings that differ from the defaults (a value equal to the default is not stored). */
const CHANGED = {
  clickMode: 'single',
  newTabBelow: true,
  motion: 'off',
  backupInterval: 360,
  windowLabel: 'favicons',
};

/**
 * The README's move. `fill` puts the data into the local build and returns the key of the
 * private list (if any). Returns both builds and what the export held.
 */
async function move(fill) {
  const profile = tempDir('profile');
  const downloads = tempDir('downloads');
  const old = await launch({ profile, extension: copyOf('chrome-mv3-everyday') });
  sessions.push(old);
  await old.cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads });
  assert.equal(old.id, LOCAL_ID, 'the everyday build has the local id');
  await old.setStorage({ ...CHANGED, language: 'en' });
  // The language switch reloads the page this sends from.
  await old.closeViews();
  const key = await fill(old);
  const before = await digest(old);

  // README 1 and 2: the key of the private list ("Show key" in the settings), the settings
  // as a file and the export, with the real buttons.
  const options = await old.extensionPage('options.html#transfer-out');
  const known = readdirSync(downloads);
  await clickText(options, 'Save as a file …');
  const settingsFile = await download(downloads, 'tab-bat-settings-', known);
  await options.evaluate(() => (location.hash = '#export'));
  await clickText(options, 'Export as a file …');
  const exportFile = await download(downloads, 'tab-bat-2', known);
  await options.close();
  const exported = JSON.parse(readFileSync(exportFile, 'utf8'));

  // README 3: the store build next to the old one, in the same profile; it starts empty.
  const store = await addExtension(old, copyOf('chrome-mv3'));
  assert.notEqual(store.id, LOCAL_ID, 'the store build has another id');
  await store.setStorage({ language: 'en' });
  await store.closeViews();
  assert.deepEqual(await digest(store), {}, 'the store build starts empty');
  const startLists = (await store.storage('lists')).lists;

  // README 3: the settings file ...
  const settingsPage = await store.extensionPage('options.html#transfer-in');
  const input = await settingsPage.waitForSelector('input[type="file"][accept^=".json"]');
  // As on a slow computer (the CI runner): the values here come late. A "Take over" clicked
  // before they were there wrote nothing and said "Taken over.".
  await settingsPage.evaluate(() => {
    const area = globalThis.chrome.storage.local;
    const get = area.get.bind(area);
    area.get = (...args) => new Promise((done) => setTimeout(done, 500)).then(() => get(...args));
  });
  await input.uploadFile(settingsFile);
  await clickText(settingsPage, 'Take over');
  const tookOver = await waitFor(async () => (await store.storage(['motion'])).motion === 'off', {
    timeout: 20000,
  });
  const settingsAfterTakeOver = await store.storage(Object.keys(CHANGED));
  // What the page says once it is done.
  const message = () =>
    settingsPage.evaluate(
      () => document.querySelector('#transfer-in .message')?.textContent.trim() ?? '',
    );
  await waitFor(async () => (await message()) !== '', { timeout: 20000 });
  const pageSays = await message();
  await settingsPage.close();

  // ... and the import: the key typed in and opened, all windows, each into its list (what
  // "Open" opens starts unchosen, as everything in the dialog does).
  const tree = await store.extensionPage('tree.html');
  const fileInput = await tree.waitForSelector('input[type="file"][hidden]');
  await fileInput.uploadFile(exportFile);
  await tree.waitForSelector('dialog[open]');
  const groupsBefore = await groupHeads(tree);
  await clickText(tree, 'All', 'dialog button');
  const byKeyboard = await firstGroupByKeyboard(tree);
  if (key) {
    await tree.type('dialog textarea', key);
    await clickText(tree, 'Open', 'dialog button');
    await waitFor(() => tree.evaluate(() => !document.querySelector('dialog textarea')?.value));
  }
  const groupsAfter = await groupHeads(tree);
  await clickText(tree, 'All', 'dialog button');
  await tree.evaluate(() => {
    const select = document.querySelector('dialog select');
    const option = [...(select?.options ?? [])].find((o) =>
      /Each into its list/.test(o.textContent),
    );
    if (select && option) {
      select.value = option.value;
      select.dispatchEvent(new Event('change', { bubbles: true }));
    }
  });
  await clickText(tree, 'Import', 'dialog .footer button');
  await waitFor(async () => (await store.nodes()).filter((n) => n.type === 'window').length > 1);
  // The import is done when nothing more comes in.
  const settledTree = async () => {
    const first = JSON.stringify(await digest(store));
    await new Promise((r) => setTimeout(r, 1500));
    return first === JSON.stringify(await digest(store));
  };
  assert.ok(await waitFor(settledTree, { timeout: 20000, every: 100 }), 'the import settles');
  await tree.close();
  return {
    old,
    store,
    before,
    exported,
    startLists,
    settingsAfterTakeOver,
    tookOver,
    pageSays,
    groupsBefore,
    groupsAfter,
    byKeyboard,
  };
}

/** The heads of the import dialog's groups (one per list of the file), as they read. */
function groupHeads(page) {
  return page.evaluate(() =>
    [...document.querySelectorAll('dialog .list-name')].map((head) =>
      head.textContent.replace(/\s+/g, ' ').trim(),
    ),
  );
}

/**
 * Space on the first group's checkbox, twice, with the keyboard: what the group's and its
 * windows' checkboxes show after each.
 */
async function firstGroupByKeyboard(page) {
  const state = () =>
    page.evaluate(() => {
      const group = document.querySelector('dialog .group');
      const box = group?.querySelector('.list-name input');
      return {
        checked: box?.checked,
        mixed: box?.indeterminate,
        windows: [...(group?.querySelectorAll('ul input') ?? [])].map((input) => input.checked),
      };
    });
  await page.focus('dialog .group .list-name input');
  await page.keyboard.press('Space');
  const off = await state();
  await page.keyboard.press('Space');
  return { off, on: await state() };
}

test('everything arrives: lists, a private list, notes, a section, the archive, settings', async (t) => {
  let key;
  const moved = await move(async (s) => {
    await s.ask({
      type: 'lists-edit',
      edit: { kind: 'create', id: 'work', name: 'Work', archiveSize: 20 },
    });
    await s.ask({
      type: 'lists-edit',
      edit: { kind: 'create', id: 'vault', name: 'Vault', archiveSize: 20 },
    });
    await s.ask({ type: 'lists-private', listId: 'vault', private: true });
    await s.ask({ type: 'lists-edit', edit: { kind: 'rename', listId: 'main', name: 'Home' } });
    await s.send({ type: 'import', target: 'keep', data: sampleBackup() });
    await waitFor(async () => (await s.nodes()).some((n) => n.name === 'Vault window'));
    key = await s.ask({ type: 'lists-key', listId: 'vault' });
    assert.match(key, /^TBK/i, 'a key code');
    return key;
  });
  const { old, store, before, exported, startLists } = moved;
  t.diagnostic(`old tree: ${JSON.stringify(before)}`);
  assert.equal(before.main.length, 4, 'Alpha, a section, Beta and an archived window');
  assert.ok(before.main.some((e) => e.archived) && before.work === undefined);
  assert.ok(
    before.Work.some((e) => e.archived),
    'archive in the second list too',
  );
  assert.ok(
    !JSON.stringify(exported).includes('vault-1'),
    'the private list is sealed in the file',
  );
  assert.equal(exported.sealed?.length, 1, 'one sealed list');

  const startName = startLists[0].name;
  const after = await digest(store, 'main');
  t.diagnostic(`new tree: ${JSON.stringify(after)}`);

  await t.test('every list, window, tab, note, section and archive entry arrived', () => {
    assert.deepEqual(after, before);
  });
  await t.test('the import showed the windows by list; the private one by name once opened', () => {
    const { groupsBefore, groupsAfter, byKeyboard } = moved;
    t.diagnostic(`groups: ${JSON.stringify({ groupsBefore, groupsAfter })}`);
    const starts = (heads) => heads.map((head) => head.split(' ')[0]);
    assert.deepEqual(starts(groupsBefore), ['Home', 'Work', 'Private']);
    assert.ok(!groupsBefore.join().includes('Vault'), 'nothing of the sealed list before');
    assert.deepEqual(starts(groupsAfter), ['Home', 'Work', 'Vault']);
    // Space on a list's checkbox leaves all its windows, and then chooses them again.
    assert.equal(byKeyboard.off.checked, false);
    assert.ok(byKeyboard.off.windows.length > 1, 'the group has its windows');
    assert.ok(
      byKeyboard.off.windows.every((on) => !on),
      'all left',
    );
    assert.equal(byKeyboard.on.checked, true);
    assert.equal(byKeyboard.on.mixed, false);
    assert.ok(byKeyboard.on.windows.every(Boolean), 'all chosen again');
  });
  await t.test('the private list is private and opens with its key', async () => {
    const lists = (await store.storage('lists')).lists;
    t.diagnostic(`lists after: ${JSON.stringify(lists)}`);
    const vault = lists.find((l) => l.name === 'Vault');
    assert.ok(vault?.private, 'private');
    assert.match(await store.ask({ type: 'lists-key', listId: vault.id }), /^TBK/i);
    assert.equal(lists.filter((l) => l.private).length, 1, 'only Vault is private');
    assert.equal(lists.find((l) => l.name === 'Work')?.archiveSize, 20, 'archive size came along');
  });
  await t.test(
    'the first list keeps the name the store build gave it (README step 4)',
    async () => {
      const lists = (await store.storage('lists')).lists;
      assert.equal(lists.find((l) => l.id === 'main')?.name, startName);
      assert.deepEqual(lists.map((l) => l.name).sort(), [startName, 'Vault', 'Work'].sort());
    },
  );
  await t.test('the settings arrived', async () => {
    assert.ok(moved.tookOver, `taken over; the page said: ${moved.pageSays}`);
    assert.equal(moved.pageSays, 'Taken over.', 'said after the settings went in');
    const got = await store.storage(Object.keys(CHANGED));
    // What the store build holds, to tell on CI where the settings went.
    const all = await store.storage(null);
    const seen = JSON.stringify({
      afterTakeOver: moved.settingsAfterTakeOver,
      keys: Object.keys(all).sort(),
      settingsTimes: all.settingsTimes,
      diagnostics: (all.diagnostics ?? []).map((d) => d.kind).slice(-40),
    });
    for (const [k, v] of Object.entries(CHANGED)) assert.equal(got[k], v, `${k}: ${seen}`);
  });
  await t.test('removing the old build leaves the store build as it is', async () => {
    await old.cdp.send('Extensions.uninstall', { id: old.id });
    assert.deepEqual(await digest(store, 'main'), before);
    assert.equal((await store.storage('lists')).lists.length, 3);
  });
});

// The old build's first list was deleted, so the export holds no list with the first list's
// id. The store build's own first list, empty but for the windows the browser has open,
// gives its place to the imported list: no empty list is left over (README step 4).
test('no empty default list after the import', async (t) => {
  const { store, startLists } = await move(async (s) => {
    await s.ask({
      type: 'lists-edit',
      edit: { kind: 'create', id: 'work', name: 'Work', archiveSize: 20 },
    });
    await s.ask({ type: 'lists-delete', listId: 'main' });
    const data = backupOf([
      { id: 'wc', name: 'Work window', listId: 'work', tabs: [tab('c1', 'work-1')] },
    ]);
    data.lists = [{ id: 'work', name: 'Work' }];
    await s.send({ type: 'import', target: 'keep', data });
    await waitFor(async () => (await s.nodes()).some((n) => n.name === 'Work window'));
    return undefined;
  });
  const lists = (await store.storage('lists')).lists;
  t.diagnostic(
    `lists in the store build: ${JSON.stringify(lists.map((l) => l.name))}; it started with ${startLists[0].name}`,
  );
  assert.deepEqual(
    lists.map((l) => l.id),
    ['work'],
    'only the imported list',
  );
  assert.deepEqual(Object.keys(await digest(store, 'main')), ['Work'], 'the window is in Work');
  const nodes = await store.nodes();
  const top = nodes.filter((n) => n.parentId === 'root');
  assert.ok(
    top.every((n) => n.listId === 'work'),
    'the open windows went along',
  );
  assert.equal((await store.storage('defaultList')).defaultList, 'work', 'new windows go there');
});
