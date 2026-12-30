/* global chrome -- code run in the extension pages and its worker */
// "Sort windows ›" in the context menu of a list's head and of a section heading, with a list
// of real size: the developer menu's test list (450 windows, 6,300 tabs), its windows named
// out of order and a section after the third. Sorting the list (chosen with the keys only)
// puts both parts in order, the heading stays in place; one undo takes it all back; sorting
// from the heading sorts only its section, and then Z to A in a tree 320 px wide, whose menu
// stays inside it; "Favorites first, then named", switched on there with the keys, stays on for
// the next menu and brings the favorite to the top of its section. A window open in the browser stays open, and nothing opens or closes.
// It checks durations against a budget: never next to other files (scripts/test-browser.mjs).
// test-browser: alone
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  chooseByKeys,
  extensionCopy,
  launch,
  pageServer,
  removeTempDirs,
  tempDir,
  waitFor,
} from './lib.mjs';

const WINDOWS = 450;
const SECTION = 'sort-test-section';

let pages;
let s;
let tree;

before(async () => {
  pages = await pageServer();
  s = await launch({ profile: tempDir('profile'), extension: extensionCopy() });
  // The interface in English: the test reads its labels.
  await s.setStorage({ language: 'en' });
  await s.closeViews();
});
after(async () => {
  await s?.close();
  await pages?.close();
  removeTempDirs();
});

/** The entries on the top level of a list, as stored, in their order, without the archive. */
function topOf(nodes, listId) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const root = nodes.find((n) => n.type === 'root');
  return root.children
    .map((id) => byId.get(id))
    .filter((n) => n && n.listId === listId && n.archivedAt === undefined);
}

/** The number in a window's name ("Window 17" → 17). */
const numberOf = (node) => Number(node.name?.replace('Window ', ''));

/** Whether the windows are in the order of the numbers in their names. */
const byName = (windows) =>
  windows.every((w, i) => i === 0 || numberOf(windows[i - 1]) < numberOf(w));

/** The same, Z to A. */
const byNameReversed = (windows) =>
  windows.every((w, i) => i === 0 || numberOf(windows[i - 1]) > numberOf(w));

/** Picks an entry of the open context menu by its label. */
async function pick(label) {
  const item = await tree.waitForFunction(
    (text) =>
      [...document.querySelectorAll('.context-menu [role^="menuitem"]')].find(
        (button) => button.querySelector('.label')?.textContent.trim() === text,
      ),
    { timeout: 10000 },
    label,
  );
  await item.click();
}

test(
  'the windows of a big list sorted once, undone, and one section alone',
  { timeout: 300000 },
  async () => {
    const testList = await s.ask({ type: 'dev-big-tree', size: 'large' });
    assert.equal(typeof testList, 'string');
    // A window open in the browser, moved into the test list at its start.
    const windowId = await s.run(
      (url) => chrome.windows.create({ url, focused: false }).then((window) => window.id),
      pages.url('open-one'),
    );
    await waitFor(async () => (await s.nodes()).some((n) => n.chromeWindowId === windowId), {
      timeout: 30000,
    });
    const nodes = await s.nodes();
    const open = nodes.find((n) => n.chromeWindowId === windowId);
    // The import gave the test list's windows ids of their own.
    const ids = topOf(nodes, testList).map((n) => n.id);
    assert.equal(ids.length, WINDOWS);
    await s.send({ type: 'move', nodeId: open.id, targetId: ids[0], position: 'before' });
    // Names out of order (a permutation of 0 … 450), and a section after the third window.
    const named = [open.id, ...ids];
    await s.send({
      type: 'batch',
      label: 'Rename',
      messages: named.map((nodeId, i) => ({
        type: 'rename',
        nodeId,
        name: `Window ${(i * 7919) % (WINDOWS + 1)}`,
      })),
    });
    await s.send({
      type: 'insert',
      node: { id: SECTION, type: 'separator', text: 'Later' },
      parentId: 'root',
    });
    await s.send({
      type: 'move',
      nodeId: SECTION,
      targetId: ids[2],
      position: 'after',
      alone: true,
    });
    assert.ok(
      await waitFor(async () => {
        const top = topOf(await s.nodes(), testList);
        return top[4]?.id === SECTION && top.filter((n) => n.name).length === WINDOWS + 1;
      }),
      'named, with the section after the third window',
    );
    const original = topOf(await s.nodes(), testList).map((n) => n.id);
    const browserWindows = await s.run(() => chrome.windows.getAll().then((all) => all.length));

    tree = await s.browser.newPage();
    tree.on('pageerror', (error) => s.errors.push(`tree: ${error.message}`));
    await tree.setViewport({ width: 700, height: 900 });
    await tree.goto(`${s.base}/tree.html`);
    const head = await tree.waitForFunction(
      () =>
        [...document.querySelectorAll('.list-head')].find(
          (li) => li.querySelector('.list-name')?.textContent.trim() === 'Test: many tabs',
        ),
      { timeout: 30000 },
    );

    // The whole list by name: the four windows before the section, and the rest after it.
    // With the keys only: the list's head focused, the menu key, ↓ and Enter.
    await head.$eval('.list-toggle', (button) => button.focus());
    await tree.keyboard.press('ContextMenu');
    await chooseByKeys(tree, {
      entry: 'Sort windows ›',
      first: 'By name (A to Z)',
      choice: 'By name (A to Z)',
      // Esc in the list goes back one level, the menu stays.
      escapeFirst: true,
    });
    // From the Enter on the order: the key presses before it are not counted.
    const sorting = Date.now();
    const sorted = (top) => {
      const at = top.findIndex((n) => n.id === SECTION);
      return at === 4 && byName(top.slice(0, at)) && byName(top.slice(at + 1));
    };
    assert.ok(
      await waitFor(async () => sorted(topOf(await s.nodes(), testList)), {
        timeout: 60000,
        every: 250,
      }),
      'sorted in both parts, the section in place',
    );
    const took = Date.now() - sorting;
    console.log(`${WINDOWS} windows sorted in ${took} ms`);
    // On the shared CI machines only written down.
    if (!process.env.CI) assert.ok(took <= 10000, `${took} ms`);
    const stored = await s.nodes();
    assert.equal(topOf(stored, testList).length, original.length);
    assert.equal(stored.find((n) => n.id === open.id).chromeWindowId, windowId);

    // One undo: as before.
    await s.send({ type: 'undo' });
    assert.ok(
      await waitFor(
        async () =>
          JSON.stringify(topOf(await s.nodes(), testList).map((n) => n.id)) ===
          JSON.stringify(original),
        { timeout: 60000, every: 250 },
      ),
      'one undo step takes the sorting back',
    );

    // From the section heading: only the section.
    const heading = await tree.waitForSelector(`.row[data-id="${SECTION}"]`, { timeout: 30000 });
    await heading.click({ button: 'right' });
    await pick('Sort windows ›');
    await pick('By name (A to Z)');
    assert.ok(
      await waitFor(
        async () => {
          const top = topOf(await s.nodes(), testList);
          return byName(top.slice(5)) && top.slice(0, 5).every((n, i) => n.id === original[i]);
        },
        { timeout: 60000, every: 250 },
      ),
      'only the section sorted',
    );

    // Z to A from the heading, in a tree 320 px wide: the six orders, the menu inside it.
    await tree.setViewport({ width: 320, height: 900 });
    const narrowHeading = await tree.waitForSelector(`.row[data-id="${SECTION}"]`, {
      timeout: 30000,
    });
    await narrowHeading.click({ button: 'right' });
    await pick('Sort windows ›');
    const menu = await tree.waitForFunction(
      () => {
        const element = document.querySelector('.context-menu');
        if (!element || element.querySelectorAll('[role^="menuitem"]').length < 9) return undefined;
        const box = element.getBoundingClientRect();
        return {
          labels: [...element.querySelectorAll('[role^="menuitem"] .label')].map((label) =>
            label.textContent.replace(label.querySelector('.hint')?.textContent ?? '', '').trim(),
          ),
          left: box.left,
          right: box.right,
          sideways: document.documentElement.scrollWidth > window.innerWidth,
        };
      },
      { timeout: 10000 },
    );
    const shown = await menu.jsonValue();
    assert.deepEqual(shown.labels, [
      'By name (A to Z)',
      'By name (Z to A)',
      'By tab count (most first)',
      'By tab count (fewest first)',
      'By last used (latest first)',
      'By last used (oldest first)',
      'Favorites first, then named',
      'Group only, keep the order',
      '‹ Back',
    ]);
    assert.ok(
      shown.left >= 0 && shown.right <= 320,
      `menu inside 320 px: ${JSON.stringify(shown)}`,
    );
    assert.equal(shown.sideways, false, 'no scrolling sideways');
    await pick('By name (Z to A)');
    assert.ok(
      await waitFor(
        async () => {
          const top = topOf(await s.nodes(), testList);
          return (
            byNameReversed(top.slice(5)) && top.slice(0, 5).every((n, i) => n.id === original[i])
          );
        },
        { timeout: 60000, every: 250 },
      ),
      'only the section sorted, Z to A',
    );
    assert.ok(
      await tree
        .waitForFunction(
          () => document.body.innerText.includes('Windows sorted by name (Z to A).'),
          { timeout: 10000 },
        )
        .then(() => true),
      'the notice says the order',
    );

    // A favorite in the middle of the section, the switch turned on with the keys.
    const favorite = topOf(await s.nodes(), testList)[200].id;
    await s.send({ type: 'set-favorite', nodeIds: [favorite], favorite: true });
    await waitFor(async () => (await s.nodes()).find((n) => n.id === favorite)?.favoriteAt);
    await tree.click(`.row[data-id="${SECTION}"]`, { button: 'right' });
    await chooseByKeys(tree, {
      entry: 'Sort windows ›',
      first: 'By name (A to Z)',
      choice: 'Favorites first, then named',
    });
    await tree.waitForSelector(
      '.context-menu [role="menuitemcheckbox"][aria-checked="true"]:focus',
      { timeout: 10000 },
    );
    // Still on for the next menu.
    await tree.keyboard.press('Escape');
    await tree.keyboard.press('Escape');

    // In a menu that opens upwards, the switch stays under the pointer when it is turned: a
    // second click turns it back, and nothing is sorted.
    await tree.setViewport({ width: 320, height: 460 });
    const row = `.row[data-id="${SECTION}"]`;
    await tree.$eval(row, (element) => element.scrollIntoView({ block: 'end' }));
    await tree.click(row, { button: 'right' });
    await pick('Sort windows ›');
    const box = await tree.waitForSelector('.context-menu [role="menuitemcheckbox"]');
    // The menu finds its place a frame after it changed: read once it stands still.
    const switchAt = () =>
      box.evaluate(async (element) => {
        const at = () => {
          const { top, left, height } = element.getBoundingClientRect();
          return { top, left, height, on: element.getAttribute('aria-checked') };
        };
        let last;
        for (let still = 0, now = at(); still < 15; now = at()) {
          still = JSON.stringify(now) === JSON.stringify(last) ? still + 1 : 0;
          last = now;
          await new Promise((resolve) => requestAnimationFrame(resolve));
        }
        return last;
      });
    const before = await switchAt();
    for (const on of ['false', 'true']) {
      await tree.mouse.click(before.left + 20, before.top + before.height / 2);
      await waitFor(async () => (await switchAt()).on === on);
      assert.deepEqual(await switchAt(), { ...before, on }, 'the switch stays where it is');
    }
    await tree.keyboard.press('Escape');
    await tree.keyboard.press('Escape');
    await tree.setViewport({ width: 320, height: 900 });
    await tree.click(`.row[data-id="${SECTION}"]`, { button: 'right' });
    await pick('Sort windows ›');
    await tree.waitForSelector('.context-menu [role="menuitemcheckbox"][aria-checked="true"]');
    await pick('By name (A to Z)');
    assert.ok(
      await waitFor(
        async () => {
          const top = topOf(await s.nodes(), testList);
          return (
            top[5].id === favorite &&
            byName(top.slice(6)) &&
            top.slice(0, 5).every((n, i) => n.id === original[i])
          );
        },
        { timeout: 60000, every: 250 },
      ),
      'the favorite at the top of its section, the others by name',
    );

    // German, the longer language: every entry still one line each, inside 320 px.
    await s.setStorage({ language: 'de' });
    await tree.reload();
    // The rows are drawn again while the page starts: right-click until the menu opens.
    assert.ok(
      await waitFor(
        async () => {
          await tree
            .click(`.row[data-id="${SECTION}"]`, { button: 'right' })
            .catch(() => undefined);
          return (await tree.$('.context-menu [role="menuitem"]')) !== null;
        },
        { timeout: 30000, every: 500 },
      ),
      'the menu of the heading opens',
    );
    await pick('Fenster sortieren ›');
    const german = await (
      await tree.waitForFunction(
        () => {
          const element = document.querySelector('.context-menu');
          const items = [...(element?.querySelectorAll('[role^="menuitem"]') ?? [])];
          if (items.length < 9) return undefined;
          const box = element.getBoundingClientRect();
          const lines = items.map((item) => {
            const label = item.querySelector('.label');
            const lineHeight = parseFloat(getComputedStyle(label).lineHeight);
            const hint = label.querySelector('.hint')?.getBoundingClientRect().height ?? 0;
            return Math.round((label.getBoundingClientRect().height - hint) / lineHeight);
          });
          return { left: box.left, right: box.right, lines };
        },
        { timeout: 10000 },
      )
    ).jsonValue();
    assert.ok(german.left >= 0 && german.right <= 320, `inside 320 px: ${JSON.stringify(german)}`);
    assert.ok(
      german.lines.every((count) => count === 1),
      `one line each: ${JSON.stringify(german)}`,
    );
    await tree.keyboard.press('Escape');
    assert.equal(
      await s.run(() => chrome.windows.getAll().then((all) => all.length)),
      browserWindows,
      'no window opened or closed',
    );
    assert.deepEqual(s.errors, []);
  },
);
