/* global chrome -- code run in the extension pages and its worker */
// Helpers for the tests in the real browser: the test Chrome from `.browsers/`,
// headless, each run with fresh profiles and folders in the temp directory. Never the
// everyday browser, never `local/`.
//
//   npm run test:browser                     builds, then runs tests/browser/*.test.mjs
//   node --test tests/browser/undo.test.mjs  one flow, against the build in .output/
//   TAB_BAT_BUILD=<folder> node --test …     against another build (an older version)
//
// Known findings that are still open run as `todo`: reported, but the run stays green (none
// at the moment).
import puppeteer, { CDPSessionEvent } from 'puppeteer-core';
import { spawn } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createServer, request as httpRequest } from 'node:http';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { NO_LOOKUPS, QUIET_CHROME } from '../../scripts/quiet-browser.mjs';
import { withoutNetworkSandbox } from '../../src/lib/browser-tests.ts';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
/** The build under test; `TAB_BAT_BUILD` points to another one (an older version, to compare). */
export const BUILD = process.env.TAB_BAT_BUILD
  ? resolve(process.env.TAB_BAT_BUILD)
  : join(ROOT, '.output', 'chrome-mv3');
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** The newest test Chrome in `.browsers/chrome` (from `npm run browsers:install`). */
export function chromePath() {
  const dir = join(ROOT, '.browsers', 'chrome');
  if (!existsSync(dir)) throw new Error('No test Chrome: run `npm run browsers:install` first.');
  const builds = readdirSync(dir)
    .filter((name) => !name.startsWith('.'))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  for (const build of builds.reverse()) {
    for (const exe of [
      join(dir, build, 'chrome-win64', 'chrome.exe'),
      join(dir, build, 'chrome-linux64', 'chrome'),
      join(
        dir,
        build,
        'chrome-mac-x64',
        'Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
      ),
      join(
        dir,
        build,
        'chrome-mac-arm64',
        'Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
      ),
    ]) {
      if (existsSync(exe)) return exe;
    }
  }
  throw new Error('No test Chrome found in .browsers/chrome.');
}

const made = [];
/** A fresh folder in the temp directory, removed at the end of the run. */
export function tempDir(prefix) {
  const dir = mkdtempSync(join(tmpdir(), `tab-bat-test-${prefix}-`));
  made.push(dir);
  return dir;
}
export function removeTempDirs() {
  for (const dir of made.splice(0)) {
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch {
      // Chrome may still hold a file for a moment; the temp directory is cleaned anyway.
    }
  }
}

/**
 * A copy of the built extension (so that a build during the run does not change it), with
 * extra host and API permissions where a test needs access without the browser's question
 * (the server on this computer, the page text of all pages with `scripting`). Copies of the
 * same build at other paths get other ids: each is a device of its own.
 */
export function extensionCopy({ hosts = [], permissions = [] } = {}) {
  if (!existsSync(join(BUILD, 'manifest.json')))
    throw new Error('No build: run `npx wxt build -b chrome` first.');
  const dir = join(tempDir('ext'), 'chrome-mv3');
  cpSync(BUILD, dir, { recursive: true });
  const file = join(dir, 'manifest.json');
  const manifest = JSON.parse(readFileSync(file, 'utf8'));
  if (hosts.length > 0)
    manifest.host_permissions = [...(manifest.host_permissions ?? []), ...hosts];
  if (permissions.length > 0)
    manifest.permissions = [...(manifest.permissions ?? []), ...permissions];
  writeFileSync(file, JSON.stringify(manifest, null, 2));
  return dir;
}

/**
 * Web pages on this computer, so that no test needs the internet: every path is a page whose
 * title is the path, with some text (for the page text search).
 */
export async function pageServer() {
  const server = createServer((request, response) => {
    const path = decodeURIComponent(new URL(request.url, 'http://x').pathname);
    if (path === '/favicon.ico') {
      response.writeHead(404).end();
      return;
    }
    const name = path.slice(1) || 'start';
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    response.end(
      `<!doctype html><title>${name}</title><meta name="description" content="Description ${name}">` +
        `<h1>Page ${name}</h1><p>Content of page ${name}, with some text to find.</p>`,
    );
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  return {
    base,
    url: (name) => `${base}/${name}`,
    close: () => {
      const closed = new Promise((r) => server.close(r));
      server.closeAllConnections();
      return closed;
    },
  };
}

/** A free port on this computer. */
export async function freePort() {
  const server = createServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  await new Promise((r) => server.close(r));
  return port;
}

/**
 * The Tab-Bat server from `server/`, on a free port, with a random token and its database
 * in a temp folder.
 */
export async function tabBatServer() {
  const port = await freePort();
  const token = randomBytes(24).toString('base64url');
  const data = join(tempDir('server'), 'tab-bat.sqlite');
  const child = spawn(process.execPath, ['src/main.ts'], {
    cwd: join(ROOT, 'server'),
    env: { ...process.env, TAB_BAT_TOKEN: token, PORT: String(port), DATA: data },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', (d) => (output += d));
  child.stderr.on('data', (d) => (output += d));
  const url = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) {
    const ok = await fetch(`${url}/v1/health`)
      .then((r) => r.ok)
      .catch(() => false);
    if (ok) break;
    if (child.exitCode !== null) throw new Error(`server does not start: ${output}`);
    await sleep(100);
    if (i === 99) {
      child.kill();
      throw new Error(`server does not answer at ${url}/v1/health: ${output}`);
    }
  }
  return {
    url,
    token,
    data,
    output: () => output,
    stop: () =>
      new Promise((r) => {
        if (child.exitCode !== null) return r();
        child.once('exit', r);
        child.kill();
        setTimeout(r, 3000).unref();
      }),
  };
}

/**
 * A folder in the temp directory, reachable over WebDAV (the part Tab-Bat uses: GET, PUT,
 * DELETE, MKCOL, MOVE, PROPFIND with depth 0 and 1). Two profiles against it are two
 * computers sharing one folder, as with a local folder and a sync program, which Chrome's
 * folder picker does not allow headless.
 */
export async function davFolder() {
  const folder = tempDir('folder');
  /** `down`: every request is answered 503, as by a server that is away. */
  const state = { requests: 0, delay: 0, down: false };
  const fileOf = (pathname) => {
    const parts = decodeURIComponent(pathname).split('/').filter(Boolean);
    if (parts.some((p) => p === '..' || p.includes('\\'))) throw new Error('bad path');
    return join(folder, ...parts);
  };
  const entry = (href, path) => {
    const stat = statSync(path);
    const dir = stat.isDirectory();
    return (
      `<d:response><d:href>${href}</d:href><d:propstat><d:prop>` +
      `<d:resourcetype>${dir ? '<d:collection/>' : ''}</d:resourcetype>` +
      `<d:getlastmodified>${stat.mtime.toUTCString()}</d:getlastmodified>` +
      (dir ? '' : `<d:getetag>"${stat.mtimeMs}-${stat.size}"</d:getetag>`) +
      `</d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>`
    );
  };
  const server = createServer(async (request, response) => {
    state.requests++;
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    if (state.delay) await sleep(state.delay);
    if (state.down) return response.writeHead(503).end();
    const url = new URL(request.url, 'http://x');
    let path;
    try {
      path = fileOf(url.pathname);
    } catch {
      return response.writeHead(400).end();
    }
    const exists = existsSync(path);
    switch (request.method) {
      case 'GET':
        if (!exists || statSync(path).isDirectory()) return response.writeHead(404).end();
        return response
          .writeHead(200, { 'Content-Type': 'application/octet-stream' })
          .end(readFileSync(path));
      case 'PUT':
        if (!existsSync(dirname(path))) return response.writeHead(409).end();
        writeFileSync(path, Buffer.concat(chunks));
        return response.writeHead(exists ? 204 : 201).end();
      case 'DELETE':
        if (!exists) return response.writeHead(404).end();
        rmSync(path, { recursive: true, force: true });
        return response.writeHead(204).end();
      case 'MKCOL':
        if (exists) return response.writeHead(405).end();
        if (!existsSync(dirname(path))) return response.writeHead(409).end();
        mkdirSync(path);
        return response.writeHead(201).end();
      case 'MOVE': {
        const to = fileOf(new URL(request.headers.destination).pathname);
        if (!exists) return response.writeHead(404).end();
        if (existsSync(to) && request.headers.overwrite === 'F')
          return response.writeHead(412).end();
        renameSync(path, to);
        return response.writeHead(201).end();
      }
      case 'PROPFIND': {
        if (!exists) return response.writeHead(404).end();
        const base =
          url.pathname.endsWith('/') || !statSync(path).isDirectory()
            ? url.pathname
            : `${url.pathname}/`;
        let body = entry(base, path);
        if (request.headers.depth === '1' && statSync(path).isDirectory()) {
          for (const name of readdirSync(path))
            body += entry(`${base}${encodeURIComponent(name)}`, join(path, name));
        }
        response.writeHead(207, { 'Content-Type': 'application/xml; charset=utf-8' });
        return response.end(
          `<?xml version="1.0" encoding="utf-8"?><d:multistatus xmlns:d="DAV:">${body}</d:multistatus>`,
        );
      }
      default:
        return response.writeHead(405).end();
    }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return {
    url: `http://127.0.0.1:${server.address().port}/`,
    folder,
    state,
    close: () => {
      const closed = new Promise((r) => server.close(r));
      server.closeAllConnections();
      return closed;
    },
  };
}

/**
 * A slow line to a server: forwards everything (WebSocket too), each HTTP request after
 * `delay` milliseconds. Makes a sync round last long enough to act in the middle of it.
 * Counts HTTP requests (`requests`) and WebSocket connections (`upgrades`) apart; `live()`
 * gives how many WebSocket connections are open now.
 */
export async function slowProxy(target) {
  const to = new URL(target);
  const state = { delay: 0, requests: 0, upgrades: 0 };
  const live = new Set();
  const sockets = new Set();
  const server = createServer((request, response) => {
    state.requests++;
    setTimeout(() => {
      const forward = httpRequest(
        {
          host: to.hostname,
          port: to.port,
          path: request.url,
          method: request.method,
          headers: request.headers,
        },
        (answer) => {
          response.writeHead(answer.statusCode ?? 502, answer.headers);
          answer.pipe(response);
        },
      );
      forward.on('error', () => response.destroy());
      request.pipe(forward);
    }, state.delay);
  });
  server.on('upgrade', (request, socket, head) => {
    state.upgrades++;
    live.add(socket);
    socket.on('close', () => live.delete(socket));
    const upstream = connect(Number(to.port), to.hostname, () => {
      const lines = [`${request.method} ${request.url} HTTP/1.1`];
      for (let i = 0; i < request.rawHeaders.length; i += 2)
        lines.push(`${request.rawHeaders[i]}: ${request.rawHeaders[i + 1]}`);
      upstream.write(`${lines.join('\r\n')}\r\n\r\n`);
      if (head?.length) upstream.write(head);
      upstream.pipe(socket);
      socket.pipe(upstream);
    });
    for (const s of [socket, upstream]) {
      sockets.add(s);
      s.on('error', () => undefined);
      s.on('close', () => {
        sockets.delete(s);
        socket.destroy();
        upstream.destroy();
      });
    }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    state,
    live: () => live.size,
    close: () => {
      for (const s of sockets) s.destroy();
      const closed = new Promise((r) => server.close(r));
      server.closeAllConnections();
      return closed;
    },
  };
}

/**
 * Waits until `check` returns something truthy, and returns that. When it does not in time, the
 * wait fails there, naming the check: a missed wait must not go on and fail later as another
 * assertion or a `TypeError` on `undefined` (#195). With `soft`, it returns the last value
 * instead (undefined when the check threw), for a caller that decides itself what a timeout
 * means; it must look at the result.
 */
export async function waitFor(check, { timeout = 10000, every = 200, soft = false } = {}) {
  const end = Date.now() + timeout;
  let value;
  for (;;) {
    value = await check().catch((error) => ({ error: String(error) }));
    if (value && !value.error) return value;
    if (Date.now() > end) {
      if (soft) return value && value.error ? undefined : value;
      throw new Error(`waitFor: not within ${timeout} ms: ${waitedFor(check, value)}`);
    }
    await sleep(every);
  }
}

/** The check of a wait that ran out, and what it gave last, short. */
function waitedFor(check, value) {
  const source = String(check).replace(/\s+/g, ' ').slice(0, 300);
  if (value && value.error) return `${source} (it threw: ${value.error.slice(0, 300)})`;
  let last;
  try {
    last = JSON.stringify(value) ?? String(value);
  } catch {
    last = String(value);
  }
  return `${source} (last: ${last.slice(0, 200)})`;
}

/** When a device last finished a sync round with a place (`server`, `webdav`, `local`). */
export async function lastRound(session, place) {
  return (await session.storage('syncStatus')).syncStatus?.places?.[place]?.lastSync ?? 0;
}

/**
 * How long no round may show itself before the rounds count as over (see `rounds`): longer than
 * a queued round takes to start behind the one that ended (a few tens of milliseconds), shorter
 * than it is worth waiting for.
 */
const QUIET_MS = 600;

/** The status of a device: when it last synced with `place`, and whether a round is marked as running. */
async function roundState(session, place) {
  const { syncStatus } = await session.storage('syncStatus');
  return { at: syncStatus?.places?.[place]?.lastSync ?? 0, syncing: Boolean(syncStatus?.syncing) };
}

/**
 * A sync round on each device, waited for until each has ended; true if they did in time
 * (a round that fails does not count as ended). The `sync-now` of a device whose round is running
 * only queues a second round behind it, which starts as soon as the first ends: so a device
 * counts as done only when its round has ended and none shows itself for `QUIET_MS` (no
 * round marked as running, no new sync time), and a test that asserts that nothing changes
 * afterwards does not race the queued one. A queued round does not begin before the mark of the
 * one before is gone; only the cleanup of old backups runs in between, without a mark, and
 * is shorter than the quiet time unless a storage location is very slow.
 */
export async function rounds(sessions, place, timeout = 15000) {
  const before = await Promise.all(sessions.map((s) => lastRound(s, place)));
  await Promise.all(sessions.map((s) => s.send({ type: 'sync-now' })));
  const quietSince = sessions.map(() => 0);
  const last = sessions.map(() => 0);
  return Boolean(
    await waitFor(
      async () => {
        const states = await Promise.all(sessions.map((s) => roundState(s, place)));
        const now = Date.now();
        return states.every(({ at, syncing }, i) => {
          if (at !== last[i] || syncing) quietSince[i] = now;
          last[i] = at;
          return at > before[i] && now - quietSince[i] >= QUIET_MS;
        });
      },
      { timeout, every: 100, soft: true },
    ),
  );
}

/**
 * Waits until the grace period of a closed window has ended for `nodeId`: only then is it
 * decided whether the window goes to the archive or stays, and the log says so
 * (`windows-closed`). The positive sign before asserting that a window did not go to the
 * archive, instead of a fixed wait past the grace period.
 */
export async function graceOver(session, nodeId, timeout = 15000) {
  return waitFor(
    async () =>
      (await session.diagnostics()).some(
        (entry) => entry.kind === 'windows-closed' && entry.data?.nodes?.includes(nodeId),
      ),
    { timeout, every: 250 },
  );
}

/**
 * Waits until a closed window is in the archive, and returns its entry. The error says where
 * it stands instead: its entry with what is in it, the windows in the archive, and the last
 * entries of the log (structure and the browser's ids only).
 */
export async function inArchive(session, nodeId, timeout = 10000) {
  const archived = await waitFor(
    async () => {
      const node = (await session.nodes()).find((n) => n.id === nodeId);
      return node?.archivedAt ? node : undefined;
    },
    { timeout, soft: true },
  );
  if (archived) return archived;
  const nodes = await session.nodes();
  const short = ({ id, type, listId, children, ...n }) => ({
    id,
    type,
    ...(type === 'window' ? { listId, children: children.length } : {}),
    chromeId: n.chromeWindowId ?? n.chromeGroupId ?? n.chromeTabId ?? null,
    closingSince: n.closingSince,
    archivedAt: n.archivedAt,
    fromArchive: n.fromArchive && true,
  });
  const window = nodes.find((n) => n.id === nodeId);
  const lines = [
    `window ${nodeId} not in the archive within ${timeout} ms (now ${Date.now()})`,
    window ? JSON.stringify([window, ...descendants(nodes, nodeId)].map(short)) : 'it is gone',
    `in the archive: ${JSON.stringify(nodes.filter((n) => n.archivedAt).map(short))}`,
    ...(await session.diagnostics()).slice(-25).map((entry) => JSON.stringify(entry).slice(0, 400)),
  ];
  throw new Error(lines.join('\n'));
}

/**
 * Waits until the background has handled the tab `tabId` was created, and everything its
 * event queued (the read of its window among it): the event is in the log, and a request
 * sent after that is answered after it (the views' requests and the browser's events go
 * through one queue). The sign before checking that a read did not bring back what it
 * should not.
 */
export async function tabEventDone(session, tabId) {
  await waitFor(async () =>
    (await session.diagnostics()).some(
      (entry) => entry.kind === 'tab-created' && entry.data?.tab === tabId,
    ),
  );
  await session.diagnostics();
}

/** A number the product waits for, read from its source, so that the tests follow when it changes. */
function numberIn(file, name) {
  const found = new RegExp(`export const ${name} = ([\\d_]+);`).exec(
    readFileSync(join(ROOT, file), 'utf8'),
  );
  if (!found) throw new Error(`${name} not found in ${file}`);
  return Number(found[1].replaceAll('_', ''));
}

/** The moment after a next tab opened in which tabs closed count as closed together and open only one. */
const NEXT_TOGETHER_MS = numberIn(
  'src/lib/background/browser-actions/next-plan.ts',
  'NEXT_TOGETHER_MS',
);
/** The grace after which a window closed in the browser becomes a step ("Window closed"). */
const WINDOW_CLOSE_GRACE_MS = numberIn('src/lib/background/context.ts', 'WINDOW_CLOSE_GRACE_MS');
/** How long an unpin is held back, in case the tab closes. */
const UNPIN_WAIT_MS = numberIn('src/lib/background/unpin.ts', 'UNPIN_WAIT_MS');

/**
 * Past the grace of a window closed just now, with room, for asserting that its close did not
 * become a step of its own. Where the close does get finished, `graceOver` waits for that.
 */
export const pastGrace = () => sleep(WINDOW_CLOSE_GRACE_MS + 1000);

/** Past the wait for an unpin, with room, for asserting what a close left pinned. */
export const pastUnpin = () => sleep(UNPIN_WAIT_MS + 900);

/**
 * The popup of the toolbar button, opened for a browser window as a click there does, once it
 * shows that window. It is a real popup: it closes when it loses the focus.
 */
export async function openPopup(session, windowId) {
  await session.run((id) => chrome.windows.update(id, { focused: true }), windowId);
  // The browser opens no second one beside a popup that is only closing.
  await popupGone(session);
  const coming = session.browser.waitForTarget(
    (x) => x.type() === 'page' && x.url().endsWith('/quicklist.html'),
    { timeout: 10000 },
  );
  await session.inWorker((id) => chrome.action.openPopup({ windowId: id }), windowId);
  const target = await coming;
  // Chrome's popups are no tabs: puppeteer has no page of its own for them.
  const page = (await target.page()) ?? (await target.asPage());
  page.on('pageerror', (error) => session.errors.push(`popup: ${error.message}`));
  await page.waitForSelector('.popup .quick input', { timeout: 10000 });
  return page;
}

/** Whether the popup closes, in a few seconds. */
export const popupGone = (session) =>
  waitFor(async () => !session.browser.targets().some((x) => x.url().endsWith('/quicklist.html')), {
    timeout: 5000,
    soft: true,
  });

/** In the popup, "This tab" › "Move to" or "Add a copy to", then the target found by name. */
export async function pickInPopup(page, what, name) {
  await page.click('.this-tab .lead');
  // Found by their place, as their words depend on the language.
  await page.click(`.this-tab .entries button:nth-of-type(${what === 'move' ? 1 : 2})`);
  const search = await page.waitForSelector('section input[role="combobox"]');
  await search.type(name);
  await page.waitForFunction(
    (wanted) => document.querySelector('section [role="option"]')?.textContent.includes(wanted),
    {},
    name,
  );
  // The popup may close before the key is answered.
  await page.keyboard.press('Enter').catch(() => undefined);
}

/**
 * Sends the background a message about a question from the browser's menu (`link-ask`,
 * `link-add`) from a connection of its own in an extension page, and returns what it answers
 * there: `link` while something waits under the token, `added` once it went in, neither when
 * nothing waits any more. The answer is the sign that the message was handled.
 */
export async function linkAnswer(page, message) {
  return page.evaluate(
    (m) =>
      new Promise((resolve, reject) => {
        const port = chrome.runtime.connect({ name: 'tree-view' });
        const timer = setTimeout(() => {
          port.disconnect();
          reject(new Error(`no answer to ${m.type}`));
        }, 10000);
        port.onMessage.addListener((answer) => {
          if (answer.type !== 'link' || answer.token !== m.token) return;
          clearTimeout(timer);
          port.disconnect();
          resolve(answer);
        });
        port.postMessage(m);
      }),
    message,
  );
}

/** Waits until nothing waits for an answer under this token any more (see `linkAnswer`). */
export async function questionOver(page, token) {
  await waitFor(async () => !(await linkAnswer(page, { type: 'link-ask', token })).link);
}

/**
 * Notes in a page with the tree which entry the background says is the active tab, from now
 * on; `activeTold` waits for one. The connection is made after the view's own, so the view has
 * been told before it.
 */
export async function noteActive(page) {
  await page.evaluate(() => {
    window.__activeTold = undefined;
    const port = chrome.runtime.connect({ name: 'tree-view' });
    port.onMessage.addListener((m) => {
      if (m.type === 'active-tab') window.__activeTold = m.nodeId;
    });
  });
}

/**
 * Waits until the view in this page was told that `nodeId` is the active tab, and has drawn
 * what follows from it (`noteActive` before): the sign before asserting what following the
 * active tab leaves as it is.
 */
export async function activeTold(page, nodeId) {
  await waitFor(() => page.evaluate((id) => window.__activeTold === id, nodeId));
  await page.evaluate(
    () => new Promise((drawn) => requestAnimationFrame(() => setTimeout(drawn, 50))),
  );
}

/**
 * Waits until the moment after the last next tab opened (`next-tab` in the log) is over in
 * which tabs closed count as closed together (`NEXT_TOGETHER_MS`, with room): a close after
 * it is one of its own.
 */
export async function pastTogether(session) {
  const last = (await session.diagnostics()).filter((entry) => entry.kind === 'next-tab').at(-1);
  if (!last) throw new Error('pastTogether: no next tab opened');
  await sleep(Math.max(0, last.t + NEXT_TOGETHER_MS + 400 - Date.now()));
}

/**
 * `count` sync rounds on each device, one after the other, each of which must end. The
 * positive sign before checking that nothing arrived meanwhile: without it, such a check
 * would also hold when no round ran at all.
 */
export async function roundsEnded(sessions, place, count = 3) {
  for (let i = 1; i <= count; i++) {
    if (!(await rounds(sessions, place))) {
      throw new Error(`sync round ${i} of ${count} with ${place} did not end on every device`);
    }
  }
}

const SCREEN = { left: 0, top: 0, width: 1600, height: 1000 };
/** Run in the worker: the screen it reports is `area`. */
function fixScreen(area) {
  chrome.system.display.getInfo = async () => [
    { id: '1', isPrimary: true, dpiX: 96, bounds: area, workArea: area },
  ];
}
const SCREEN_PATCH = `(${fixScreen})(${JSON.stringify(SCREEN)})`;

/**
 * Starts the test Chrome headless with a profile and the extension. Same profile and same
 * extension path again: the same device after a restart (`restore` like the everyday
 * browser with "continue where you left off"). `asStarted`: the start as the background makes
 * it, with its tree window and the autostart setting as stored (for tests of the start itself).
 */
export async function launch({
  profile,
  extension,
  restore = false,
  incognito = true,
  args = [],
  asStarted = false,
}) {
  const browser = await puppeteer.launch({
    executablePath: chromePath(),
    pipe: true,
    ignoreDefaultArgs: true,
    protocolTimeout: 60000,
    args: [
      '--headless=new',
      '--remote-debugging-pipe',
      `--user-data-dir=${profile}`,
      '--screen-info={0,0 1600x1000}',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-search-engine-choice-screen',
      '--enable-unsafe-extension-debugging',
      '--lang=de',
      ...QUIET_CHROME,
      NO_LOOKUPS,
      // GitHub's Ubuntu runners do not allow Chrome's sandbox (user namespaces); only there.
      ...(process.env.CI ? ['--no-sandbox'] : []),
      ...(restore ? ['--restore-last-session'] : []),
      ...withoutNetworkSandbox(args, process.platform),
    ],
  });
  let cdp;
  let id;
  try {
    cdp = await browser.target().createCDPSession();
    workerStarts(cdp);
    // Loaded once, the extension stays in the profile; loading it again from the same path
    // keeps its id and data.
    ({ id } = await cdp.send('Extensions.loadUnpacked', {
      path: extension,
      enableInIncognito: incognito,
    }));
  } catch (error) {
    // Without this the browser keeps running (and holds the profile folder, on Windows).
    await closeBrowser(browser);
    throw error;
  }
  const session = new Session(browser, cdp, id);
  try {
    await session.keepScreen();
    await session.fixWorker();
    if (asStarted) return session;
    // No tree window of its own at the start: a view keeps the worker awake. On a new
    // profile the start after installing opens the tree window (autostart is on until set):
    // it is waited for and closed before autostart goes off, so that it cannot come later
    // (a question from a private window would go into it).
    const fresh = await session.inWorker(() =>
      chrome.storage.local.get('autostart').then((v) => !('autostart' in v)),
    );
    if (fresh) await session.closeTreeWindow({ coming: true });
    await session.inWorker(() => chrome.storage.local.set({ autostart: false }));
  } catch (error) {
    await session.close();
    throw error;
  }
  return session;
}

/**
 * Loads a second extension into the browser a session runs in (as installing another build
 * next to the first in the everyday browser): a session of its own, set up like the first.
 */
export async function addExtension(session, extension, { incognito = true } = {}) {
  const { id } = await session.cdp.send('Extensions.loadUnpacked', {
    path: extension,
    enableInIncognito: incognito,
  });
  const other = new Session(session.browser, session.cdp, id);
  await other.keepScreen();
  await other.fixWorker();
  const fresh = await other.inWorker(() =>
    chrome.storage.local.get('autostart').then((v) => !('autostart' in v)),
  );
  if (fresh) await other.closeTreeWindow({ coming: true });
  await other.inWorker(() => chrome.storage.local.set({ autostart: false }));
  return other;
}

/** Sets up a port like the tree view's in a settings page, collecting what the background sends. */
async function connectControl(page) {
  await page.evaluate((name) => {
    window.__messages = [];
    const connect = () => {
      const port = chrome.runtime.connect({ name });
      port.onMessage.addListener((m) => window.__messages.push(m));
      port.onDisconnect.addListener(() => (window.__port = undefined));
      window.__port = port;
      return port;
    };
    window.__send = (m) => (window.__port ?? connect()).postMessage(m);
  }, 'tree-view');
}

/** Per browser connection: the service workers started so far, and who is told of the next. */
const startsOf = new WeakMap();
/**
 * Keeps the starts of service workers from the first call on: `launch` calls it before it
 * loads the extension, which ends the worker an earlier run of the profile brought along.
 */
function workerStarts(cdp) {
  const connection = cdp.connection();
  let starts = startsOf.get(connection);
  if (!starts) {
    starts = { started: [], listeners: new Set() };
    startsOf.set(connection, starts);
    const { started, listeners } = starts;
    connection.on('Target.targetCreated', ({ targetInfo }) => {
      if (targetInfo.type !== 'service_worker') return;
      started.push(targetInfo);
      for (const tell of [...listeners]) tell();
    });
  }
  return starts;
}

export class Session {
  constructor(browser, cdp, id) {
    this.browser = browser;
    this.cdp = cdp;
    this.id = id;
    this.base = `chrome-extension://${id}`;
    this.page = undefined;
    this.errors = [];
    /** How the worker asked last ended, if it did; for the message when no other comes. */
    this.workerEnded = undefined;
  }

  isWorker(targetInfo) {
    return targetInfo.type === 'service_worker' && targetInfo.url.startsWith(this.base);
  }

  /** The target id of the service worker, if it runs; the newest, if an old one is still listed. */
  async workerTarget() {
    const { targetInfos } = await this.cdp.send('Target.getTargets');
    const ids = targetInfos.filter((t) => this.isWorker(t)).map((t) => t.targetId);
    const newest = this.newestWorker();
    return ids.includes(newest) ? newest : ids[0];
  }

  /** The target id of the worker started last, as Chrome reported it; undefined if none was. */
  newestWorker() {
    return workerStarts(this.cdp).started.findLast((t) => this.isWorker(t))?.targetId;
  }

  /** Whether the service worker runs right now. */
  async workerRunning() {
    return Boolean(await this.workerTarget());
  }

  /**
   * Runs a function in the service worker (waits for Chrome to start it). Through the
   * protocol directly: puppeteer's worker handles go stale after a stop.
   */
  async inWorker(fn, ...args) {
    // A worker that ended or was replaced while asked: the next one is asked. Until a time,
    // not 20 tries, which a slow start under load could use up.
    const end = Date.now() + 20000;
    for (;;) {
      try {
        return await this.inWorkerOnce(fn, args);
      } catch (error) {
        if (Date.now() > end || !/context|Target closed|No target/i.test(String(error)))
          throw error;
        await sleep(250);
      }
    }
  }

  /**
   * Chrome can still let a session attach to a worker that has just ended with an update or a
   * reload of the extension: it never answers there, and never reports the session as closed.
   * The sign is the next worker starting: then the function runs there (see `inWorker`).
   *
   * A worker is there for the protocol before its script has run, without `chrome` until then
   * (nine starts in ten were asked that early): the function runs once Chrome reports the
   * script as run (`Inspector.workerScriptLoaded`, reported at once by one that has).
   */
  async inWorkerOnce(fn, args) {
    const targetId = await waitFor(() => this.workerTarget(), {
      timeout: 15000,
      every: 100,
      soft: true,
    });
    if (!targetId) {
      throw new Error(
        this.workerEnded
          ? `No service worker: ${this.workerEnded}, and Chrome started no other`
          : 'No service worker',
      );
    }
    const { listeners } = workerStarts(this.cdp);
    let check;
    const replaced = new Promise((_, reject) => {
      check = () => {
        const newest = this.newestWorker();
        if (newest !== undefined && newest !== targetId)
          reject(new Error('Target closed: another worker started'));
      };
    });
    // ignore: the race below takes it; a worker replaced after its answer needs nothing.
    replaced.catch(() => undefined);
    listeners.add(check);
    // One that started since the target was read.
    check();
    let sessionId;
    try {
      ({ sessionId } = await this.cdp.send('Target.attachToTarget', { targetId, flatten: true }));
      const worker = this.cdp.connection().session(sessionId);
      // Its process ended: nothing sent there is answered any more. Or it stopped.
      const ended = new Promise((_, reject) => {
        worker.once(CDPSessionEvent.Disconnected, () =>
          reject(new Error('Target closed: the worker stopped')),
        );
        worker.once('Inspector.targetCrashed', () => {
          this.workerEnded = 'the process of the last one ended';
          reject(new Error(`Target closed: ${this.workerEnded}`));
        });
      });
      let timer;
      const loaded = new Promise((resolve, reject) => {
        worker.once('Inspector.workerScriptLoaded', resolve);
        timer = setTimeout(
          () => reject(new Error('The service worker did not run its script within 20 s')),
          20000,
        );
      });
      // ignore: the races below take them; one that comes after the answer needs nothing.
      for (const promise of [ended, loaded]) promise.catch(() => undefined);
      await Promise.race([loaded, ended, replaced]).finally(() => clearTimeout(timer));
      const evaluated = worker.send('Runtime.evaluate', {
        expression: `(${fn})(...${JSON.stringify(args)})`,
        awaitPromise: true,
        returnByValue: true,
      });
      const { result, exceptionDetails } = await Promise.race([evaluated, ended, replaced]);
      this.workerEnded = undefined;
      if (exceptionDetails)
        throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
      return result.value;
    } finally {
      listeners.delete(check);
      // ignore: a worker that ended took the session along.
      if (sessionId)
        await this.cdp.send('Target.detachFromTarget', { sessionId }).catch(() => undefined);
    }
  }

  /**
   * Headless Chrome reports odd screens; a fixed one in the worker running now (later starts
   * get it from `keepScreen`), and no setup at the top.
   */
  async fixWorker() {
    // A new profile: the install handler sets `setupPending` on its own time; cleared before
    // that lands, the setup would come back at the top of some test runs and not of others.
    // The write itself is the sign: Chrome sends the install event only once it has started its
    // window, which took 12 s under load.
    await this.inWorker(
      () =>
        new Promise((resolve) => {
          const written = (values) => 'setupPending' in values && resolve(true);
          chrome.storage.local.onChanged.addListener(written);
          void chrome.storage.local.get('setupPending').then(written);
        }),
    );
    await this.inWorker(fixScreen, SCREEN);
    await this.inWorker(() => chrome.storage.local.set({ setupPending: false }));
  }

  /**
   * The fixed screen in every run of the worker, also after it slept: in memory only, it
   * went with a stop, and headless Chrome then crashed when the tree window placed a new
   * window on the screen it reported (a window opened after a wake was missing from the
   * tree). Each start of the worker waits for the debugger; the screen is set before its
   * script runs.
   *
   * Puppeteer attaches to every new worker as well and lets it run at once, so the worker
   * may run its script before the breakpoint here is set; then no pause comes. Waiting for
   * one left that run without the screen (headless Chrome crashed when it opened a window)
   * and kept this session attached with the breakpoint set, which paused the next start of
   * the worker. So the screen is set at every pause and once more after letting it run,
   * and the session always detaches.
   */
  async keepScreen() {
    // A session of its own: the workers `inWorker` attaches to are reported on `cdp`.
    const watch = await this.browser.target().createCDPSession();
    watch.on('Target.attachedToTarget', ({ sessionId, targetInfo, waitingForDebugger }) => {
      const worker = watch.connection().session(sessionId);
      const setScreen = () => worker.send('Runtime.evaluate', { expression: SCREEN_PATCH });
      const patch = async () => {
        if (!targetInfo.url.startsWith(this.base)) return;
        if (!waitingForDebugger) {
          await setScreen();
          return;
        }
        // Before its script (or any later one, the evaluation below included): set, and on.
        worker.on('Debugger.paused', () => {
          // ignore: a worker that stopped meanwhile; detaching lets a paused one run on.
          setScreen()
            .then(() => worker.send('Debugger.resume'))
            .catch(() => undefined);
        });
        await worker.send('Debugger.enable');
        await worker.send('Debugger.setInstrumentationBreakpoint', {
          instrumentation: 'beforeScriptExecution',
        });
        await worker.send('Runtime.runIfWaitingForDebugger');
        // Already running (let go by Puppeteer before the breakpoint was set): set now. Paused
        // at the breakpoint instead: this runs in the pause, before the script.
        await setScreen();
      };
      patch()
        // ignore: a worker that stopped again needs no screen; its next start gets it.
        .catch(() => undefined)
        .then(() => waitingForDebugger && worker.send('Runtime.runIfWaitingForDebugger'))
        .catch(() => undefined)
        .then(() => watch.send('Target.detachFromTarget', { sessionId }))
        .catch(() => undefined);
    });
    await watch.send('Target.setAutoAttach', {
      autoAttach: true,
      waitForDebuggerOnStart: true,
      flatten: true,
      filter: [{ type: 'service_worker' }],
    });
  }

  /**
   * Whether the worker running now has the fixed screen (see `keepScreen`): set up, and
   * let go (no session of the test left attached to it, which would pause its next start).
   */
  async screenFixed() {
    const attached = async () => {
      const { targetInfos } = await this.cdp.send('Target.getTargets');
      return targetInfos.some(
        (t) => t.type === 'service_worker' && t.url.startsWith(this.base) && t.attached,
      );
    };
    if (
      !(await waitFor(async () => !(await attached()), { timeout: 5000, every: 50, soft: true }))
    ) {
      return false;
    }
    return this.inWorker(() => String(chrome.system.display.getInfo).includes('isPrimary: true'));
  }

  /**
   * Stops the service worker as Chrome does after 30 s without anything to do: its
   * memory goes, `storage.session` stays. Through a web page's protocol session, as an
   * extension page would keep the worker awake. True once it is stopped; with `mayWake`, once
   * Chrome reported it stopped, even if something (a browser event) woke it again at once.
   */
  async stopWorker({ mayWake = false } = {}) {
    // A web page that closes meanwhile (a tab Tab-Bat is just replacing) takes its protocol
    // session along: the next one is tried.
    for (let attempt = 0; ; attempt++) {
      let page = (await this.browser.pages()).find((p) => !p.url().startsWith(this.base));
      if (!page) page = await this.browser.newPage();
      try {
        return await this.stopWorkerFrom(page, { mayWake });
      } catch (error) {
        if (attempt >= 3 || !/Session closed|Target closed/i.test(String(error))) throw error;
      }
    }
  }

  async stopWorkerFrom(page, { mayWake = false } = {}) {
    const session = await page.createCDPSession();
    const versions = new Map();
    /** Versions told to stop; one of them reported stopped. */
    const stopping = new Set();
    let reportedStopped = false;
    session.on('ServiceWorker.workerVersionUpdated', (e) => {
      for (const v of e.versions) {
        versions.set(v.versionId, v);
        if (stopping.has(v.versionId) && v.runningStatus === 'stopped') reportedStopped = true;
      }
    });
    try {
      await session.send('ServiceWorker.enable');
      await waitFor(
        async () => [...versions.values()].some((v) => v.scriptURL.startsWith(this.base)),
        // None reported: nothing to stop, and the wait below says whether it runs.
        { timeout: 3000, every: 50, soft: true },
      );
      for (const v of versions.values()) {
        if (v.scriptURL.startsWith(this.base) && v.runningStatus !== 'stopped') {
          stopping.add(v.versionId);
          await session.send('ServiceWorker.stopWorker', { versionId: v.versionId });
        }
      }
      return Boolean(
        await waitFor(async () => (mayWake && reportedStopped) || !(await this.workerRunning()), {
          timeout: 5000,
          every: 50,
          soft: true,
        }),
      );
    } finally {
      await session.detach().catch(() => undefined);
    }
  }

  /**
   * Closes the tree window the background opened, once it is there. `coming`: it is sure to
   * open (the start of a new profile, autostart still on), however long the start takes
   * under load; otherwise it is waited for a moment only.
   */
  async closeTreeWindow({ coming = false } = {}) {
    const tree = `${this.base}/tree.html`;
    const open = await waitFor(
      async () => this.extensionPages().some((t) => t.url().startsWith(tree)),
      { timeout: coming ? 60000 : 5000, every: 50, soft: !coming },
    );
    if (!open) return;
    for (const target of this.extensionPages()) {
      if (!target.url().startsWith(tree)) continue;
      const page = await target.page();
      await page.close();
    }
    const closed = await waitFor(
      async () => !this.extensionPages().some((t) => t.url().startsWith(tree)),
      { timeout: 5000, every: 50, soft: true },
    );
    if (!closed) throw new Error('The tree window did not close');
  }

  /**
   * The tab whose address `match` accepts, once it is there. Attaches to that one only:
   * `browser.pages()` attaches to every page, which took 30 s under load.
   */
  async pageWhere(match, { timeout = 10000 } = {}) {
    const target = await this.browser.waitForTarget((t) => t.type() === 'page' && match(t.url()), {
      timeout,
    });
    return target.page();
  }

  /** The extension pages Chrome shows (tree window, side panel, options). */
  extensionPages() {
    return this.browser
      .targets()
      .filter((t) => t.type() === 'page' && t.url().startsWith(this.base));
  }

  /**
   * A tab of the extension that runs none of its code (its manifest): calls to the browser
   * from there do not wake the service worker, unlike a view. Open it before the worker
   * sleeps, as opening a tab wakes it.
   */
  async quiet() {
    if (this.quietPage && (await this.quietPage.evaluate(() => true).catch(() => false)))
      return this.quietPage;
    // In a window of its own, so that closing test windows does not close it.
    const url = `${this.base}/manifest.json#quiet-${Date.now()}`;
    await this.run((u) => chrome.windows.create({ url: u, focused: false }), url);
    const target = await this.browser.waitForTarget((t) => t.url() === url, { timeout: 10000 });
    this.quietPage = await target.page();
    return this.quietPage;
  }

  /** Closes all extension pages but the quiet one, so that nothing keeps the worker awake. */
  async closeViews() {
    // A page the extension is still opening (the setup at install) can leave puppeteer's
    // attach or close waiting for good: each gets a limit, and a page left open is tried
    // once more after a moment.
    const limit = (promise) =>
      Promise.race([promise.catch(() => 'failed'), sleep(5000).then(() => 'timeout')]);
    for (let round = 0; round < 2; round++) {
      let stuck = false;
      for (const target of this.extensionPages()) {
        if (target.url().includes('/manifest.json')) continue;
        const page = await limit(target.page());
        if (page === 'timeout') stuck = true;
        if (!page || typeof page === 'string') continue;
        if ((await limit(page.close())) === 'timeout') stuck = true;
      }
      if (!stuck) break;
      await sleep(500);
    }
    this.page = undefined;
  }

  /** A new tab with one of the extension's pages, loaded. */
  async extensionPage(path) {
    const page = await this.browser.newPage();
    await page.goto(`${this.base}/${path}`);
    return page;
  }

  /**
   * An extension page to read and send from: the settings page, with a port like the tree
   * view's that collects what the background sends.
   */
  async control() {
    if (this.page && !this.page.isClosed()) return this.page;
    const page = await this.extensionPage('options.html');
    page.on('pageerror', (error) => this.errors.push(`options: ${error.message}`));
    await connectControl(page);
    this.page = page;
    return page;
  }

  /**
   * Sends a message as the tree view does. A port message has no answer: whether it did
   * anything is for the test to wait for (a state, not a time). It throws when the port is
   * gone and could not be connected again.
   */
  async send(message) {
    const page = await this.control();
    await page.evaluate((m) => window.__send(m), message);
  }

  /** What the background sent to the port since the last call. */
  async messages() {
    const page = await this.control();
    return page.evaluate(() => window.__messages.splice(0));
  }

  /**
   * Asks the background as the settings page does; throws its error. No answer at all means
   * the background has not finished its start (it drops such a request, and the settings page
   * says "try again"): asked again until it answers. Taken for done, the request was lost, and
   * a later one failed with "This list no longer exists" (Firefox, under load).
   */
  async ask(message) {
    const page = await this.control();
    const end = Date.now() + 30000;
    let answer;
    for (;;) {
      answer = await page.evaluate((m) => chrome.runtime.sendMessage(m), message);
      // The one request that never gets an answer.
      if (answer !== undefined || message?.type === 'sync-now') break;
      if (Date.now() > end) throw new Error(`No answer from the background to ${message?.type}`);
      await sleep(100);
    }
    if (answer && answer.ok === false) throw new Error(answer.error);
    return answer?.value;
  }

  async storage(keys = null) {
    const page = await this.control();
    return page.evaluate((k) => chrome.storage.local.get(k), keys);
  }

  async setStorage(values) {
    const page = await this.control();
    if (!('language' in values)) {
      await page.evaluate((v) => chrome.storage.local.set(v), values);
      return;
    }
    // The settings page loads itself again when the language changes (followLanguageSetting),
    // which may cut off the answer and always drops what `control()` set up in it.
    const reloaded = page
      .waitForNavigation({ timeout: 3000 })
      .then(() => true)
      .catch(() => false);
    try {
      await page.evaluate((v) => chrome.storage.local.set(v), values);
    } catch (error) {
      if (!/Execution context was destroyed/.test(String(error))) throw error;
    }
    if (await reloaded) await connectControl(page);
  }

  /** The tree as stored: all nodes in IndexedDB `tab-bat`, store `nodes`. */
  async nodes() {
    const page = await this.control();
    return page.evaluate(
      () =>
        new Promise((resolve, reject) => {
          const open = indexedDB.open('tab-bat');
          open.onerror = () => reject(open.error);
          open.onsuccess = () => {
            const request = open.result.transaction('nodes').objectStore('nodes').getAll();
            request.onsuccess = () => {
              open.result.close();
              resolve(request.result);
            };
            request.onerror = () => reject(request.error);
          };
        }),
    );
  }

  /** Everything the extension keeps in IndexedDB, all databases and stores, as text. */
  async allIndexedDb() {
    const page = await this.control();
    return page.evaluate(async () => {
      const out = {};
      for (const { name } of await indexedDB.databases()) {
        const db = await new Promise((res, rej) => {
          const r = indexedDB.open(name);
          r.onsuccess = () => res(r.result);
          r.onerror = () => rej(r.error);
        });
        for (const store of db.objectStoreNames) {
          const values = await new Promise((res) => {
            const r = db.transaction(store).objectStore(store).getAll();
            r.onsuccess = () => res(r.result);
            r.onerror = () => res([`(not readable: ${r.error})`]);
          });
          out[`${name}/${store}`] = JSON.stringify(values, (_, v) =>
            typeof FileSystemHandle !== 'undefined' && v instanceof FileSystemHandle
              ? `handle:${v.name}`
              : v,
          );
        }
        db.close();
      }
      return out;
    });
  }

  /**
   * The tree as the background has it now, private windows included: the snapshot a view
   * gets when it connects.
   */
  async viewNodes() {
    const page = await this.control();
    return page.evaluate(
      () =>
        new Promise((resolve) => {
          const port = chrome.runtime.connect({ name: 'tree-view' });
          port.onMessage.addListener((m) => {
            if (m.type === 'snapshot') {
              port.disconnect();
              resolve(m.nodes);
            }
          });
        }),
    );
  }

  /** The browser's windows with their tabs, as `windows.getAll` reports them. */
  async windows() {
    const page = await this.control();
    return page.evaluate(() => chrome.windows.getAll({ populate: true }));
  }

  /** Runs a function in an extension page with the `chrome` API (not the worker). */
  async run(fn, ...args) {
    const page = await this.control();
    return page.evaluate(fn, ...args);
  }

  async diagnostics() {
    const page = await this.control();
    return page.evaluate(
      () =>
        new Promise((resolve) => {
          const port = chrome.runtime.connect({ name: 'tree-view' });
          port.onMessage.addListener((m) => {
            if (m.type === 'diagnostics') {
              port.disconnect();
              resolve(m.data.entries);
            }
          });
          port.postMessage({ type: 'get-diagnostics' });
        }),
    );
  }

  /** Quits the browser as the user would (the session is saved); killed if it hangs. */
  async close() {
    await closeBrowser(this.browser);
  }
}

/**
 * Closes a browser and waits until its process is gone: a start on the same profile, or a copy
 * of it, fails while one still runs. One that does not close within 15 s is ended.
 */
async function closeBrowser(browser) {
  const quit = browser.close().then(
    () => true,
    () => false,
  );
  const hang = new Promise((r) => setTimeout(() => r(false), 15000).unref());
  if (await Promise.race([quit, hang])) return;
  const child = browser.process();
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const gone = new Promise((r) => child.once('exit', r));
  child.kill('SIGKILL');
  await gone;
}

/** A window or tab in the tree by a test, as a backup to import (the format of `import`). */
export function backupOf(windows) {
  const nodes = [{ id: 'root', type: 'root', children: [], parentId: null }];
  for (const w of windows) {
    nodes[0].children.push(w.id);
    nodes.push({
      id: w.id,
      type: 'window',
      name: w.name,
      children: w.tabs.map((t) => t.id),
      chromeWindowId: null,
      createdAt: 0,
      parentId: 'root',
      ...(w.listId ? { listId: w.listId } : {}),
      ...(w.locked ? { locked: true } : {}),
      ...(w.nextOnClose ? { nextOnClose: w.nextOnClose } : {}),
    });
    for (const t of w.tabs) {
      nodes.push({
        id: t.id,
        type: 'tab',
        url: t.url,
        title: t.title ?? t.url,
        children: [],
        parentId: w.id,
        chromeTabId: null,
        pinned: Boolean(t.pinned),
        active: Boolean(t.active),
        ...(t.container ? { container: t.container } : {}),
        ...(t.startTab ? { startTab: true } : {}),
      });
    }
  }
  return { format: 'tab-bat-backup', version: 2, createdAt: Date.now(), nodes };
}

/**
 * The numbers the tree's head should show for these nodes (as the view has them, private
 * windows included): the windows of the tree without the archive and their tabs, and of them
 * the open ones, as "open/all" for windows and tabs.
 */
export function headNumbers(nodes) {
  const root = nodes.find((n) => n.type === 'root');
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const counts = { openWindows: 0, openTabs: 0, windows: 0, tabs: 0 };
  for (const id of root?.children ?? []) {
    const window = byId.get(id);
    if (window?.type !== 'window' || window.archivedAt !== undefined) continue;
    const tabs = descendants(nodes, id).filter((n) => n.type === 'tab');
    counts.windows++;
    counts.tabs += tabs.length;
    if (window.chromeWindowId === null) continue;
    counts.openWindows++;
    counts.openTabs += tabs.filter((tab) => tab.chromeTabId !== null).length;
  }
  return counts;
}

/** The sentence a screen reader reads for the head's numbers, as the tests expect it. */
export function headSentence(c, language) {
  const n = (v) => v.toLocaleString(language);
  return language === 'de'
    ? `${n(c.openWindows)} von ${n(c.windows)} ${c.windows === 1 ? 'Fenster' : 'Fenstern'} offen, ` +
        `${n(c.openTabs)} von ${n(c.tabs)} ${c.tabs === 1 ? 'Tab' : 'Tabs'} offen`
    : `${n(c.openWindows)} of ${n(c.windows)} ${c.windows === 1 ? 'window' : 'windows'} open, ` +
        `${n(c.openTabs)} of ${n(c.tabs)} ${c.tabs === 1 ? 'tab' : 'tabs'} open`;
}

/**
 * What the tree's head shows in a page: the short numbers as shown ("4/25", "23/4,233"), the
 * bold ones, what a screen reader reads and the tooltip.
 */
export function headSeen(page) {
  return page.$eval('.toolbar .overview', (head) => ({
    shown: [...head.querySelectorAll('.shown .part')].map((part) =>
      part.textContent.replace(/\s/g, ''),
    ),
    bold: [...head.querySelectorAll('.shown .open')].map((e) => e.textContent),
    hidden: head.querySelector('.shown').getAttribute('aria-hidden'),
    label: head.querySelector('.sr-only').textContent,
    title: head.title,
  }));
}

/** The children of a node in the tree, in order. */
export function childrenOf(nodes, id) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  return (byId.get(id)?.children ?? []).map((c) => byId.get(c)).filter(Boolean);
}

/** All nodes below a node, depth first, in order. */
export function descendants(nodes, id) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const out = [];
  const walk = (nodeId) => {
    for (const child of byId.get(nodeId)?.children ?? []) {
      const node = byId.get(child);
      if (!node) continue;
      out.push(node);
      walk(child);
    }
  };
  walk(id);
  return out;
}

/**
 * How the stored tree differs from the browser: every normal window has exactly one window
 * entry, every open tab exactly one tab entry in the right window and order, with its
 * address; nothing is marked open that is not. Private windows are never stored.
 */
export function differences(nodes, windows, { extensionBase } = {}) {
  const problems = [];
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const normal = windows.filter((w) => !w.incognito && w.type === 'normal');
  const own = (w) =>
    extensionBase && w.tabs.every((t) => (t.url || t.pendingUrl || '').startsWith(extensionBase));
  const browserWindows = new Map(normal.filter((w) => !own(w)).map((w) => [w.id, w]));
  const allTabs = new Map(windows.flatMap((w) => w.tabs.map((t) => [t.id, t])));
  const windowNodes = nodes.filter((n) => n.type === 'window' && n.chromeWindowId !== null);
  const seenWindows = new Map();
  for (const node of windowNodes) {
    if (seenWindows.has(node.chromeWindowId)) {
      problems.push(
        `window ${node.chromeWindowId} twice in the tree (${seenWindows.get(node.chromeWindowId)}, ${node.id})`,
      );
    }
    seenWindows.set(node.chromeWindowId, node.id);
    if (!windows.some((w) => w.id === node.chromeWindowId)) {
      problems.push(
        `entry ${node.id} (${node.name ?? 'no name'}) counts as open, window ${node.chromeWindowId} does not exist`,
      );
    }
  }
  for (const [id, w] of browserWindows) {
    const node = windowNodes.find((n) => n.chromeWindowId === id);
    if (!node) {
      problems.push(`window ${id} (${w.tabs.length} tabs) missing from the tree`);
      continue;
    }
    const open = descendants(nodes, node.id).filter(
      (n) => n.type === 'tab' && n.chromeTabId !== null,
    );
    const inTree = open.map((n) => n.chromeTabId);
    const inBrowser = w.tabs.map((t) => t.id);
    const missing = inBrowser.filter((t) => !inTree.includes(t));
    const extra = inTree.filter((t) => !inBrowser.includes(t));
    if (missing.length)
      problems.push(`window ${id}: tabs ${missing.join(',')} missing from the tree`);
    if (extra.length)
      problems.push(`window ${id}: tabs ${extra.join(',')} in the tree, but not in the window`);
    if (!missing.length && !extra.length && inTree.join() !== inBrowser.join()) {
      problems.push(
        `window ${id}: order in the tree ${inTree.join(',')} instead of ${inBrowser.join(',')}`,
      );
    }
    for (const n of open) {
      const tab = allTabs.get(n.chromeTabId);
      const url = tab && (tab.url || tab.pendingUrl);
      if (tab && url && n.url !== url)
        problems.push(`tab ${n.chromeTabId}: tree ${n.url}, browser ${url}`);
    }
  }
  const tabIds = new Map();
  for (const n of nodes) {
    if (n.type !== 'tab' || n.chromeTabId === null) continue;
    if (tabIds.has(n.chromeTabId)) problems.push(`tab ${n.chromeTabId} twice in the tree`);
    tabIds.set(n.chromeTabId, n.id);
    if (!allTabs.has(n.chromeTabId))
      problems.push(`entry ${n.id} counts as open tab ${n.chromeTabId}, which does not exist`);
    const parent = byId.get(n.parentId);
    if (!parent) problems.push(`entry ${n.id} without parent ${n.parentId}`);
  }
  for (const n of nodes) {
    for (const c of n.children ?? []) {
      if (!byId.has(c)) problems.push(`${n.id} names child ${c}, which is missing`);
      else if (byId.get(c).parentId !== n.id)
        problems.push(`${c} is below ${n.id}, but names ${byId.get(c).parentId}`);
    }
  }
  return problems;
}

/**
 * What a view is told when it connects, up to the active tab, which the background sends
 * after everything else it says at the start (the trees shown read only among it): read
 * from a port of its own, not from messages that may never have come.
 */
export async function viewGreeting(s) {
  const page = await s.control();
  return page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const got = [];
        const port = chrome.runtime.connect({ name: 'tree-view' });
        const timer = setTimeout(() => {
          port.disconnect();
          reject(new Error(`no 'active-tab' after: ${got.map((m) => m.type).join(', ')}`));
        }, 10000);
        port.onMessage.addListener((m) => {
          got.push(m);
          if (m.type !== 'active-tab') return;
          clearTimeout(timer);
          port.disconnect();
          resolve(got);
        });
      }),
  );
}

/**
 * Waits until the stored tree matches the browser, and still does a moment later (late
 * events); returns the differences left. Never empty without a comparison made: when the tree
 * or the windows could not be read, the last error is the answer.
 */
export async function settled(session, timeout = 10000) {
  let problems = ['not compared: no try in time'];
  const check = async () => {
    try {
      problems = differences(await session.nodes(), await session.windows(), {
        extensionBase: session.base,
      });
    } catch (error) {
      problems = [`not compared: ${String(error).slice(0, 300)}`];
    }
    return problems.length === 0;
  };
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await waitFor(check, { timeout: Math.max(0, end - Date.now()), every: 300, soft: true })) {
      // Still the same for a moment: no late event may change the tree meanwhile. Looked at
      // again and again, so that a difference ends the moment at once and is the answer.
      const stable = Date.now() + 1000;
      while (Date.now() < stable && (await check())) await sleep(250);
      if (problems.length === 0) return [];
    }
  }
  return problems;
}

/**
 * A text with everything packed in it unpacked as well: the storage and the server get
 * gzip in base64 (`H4sI…`), also inside the unpacked text. Without a key that is all; with
 * one it stays sealed.
 */
export function readable(text) {
  let out = text;
  for (const match of text.match(/H4sI[A-Za-z0-9+/=_-]{8,}/g) ?? []) {
    try {
      out += `\n${readable(gunzipSync(Buffer.from(match, 'base64')).toString('utf8'))}`;
    } catch {
      // Not gzip after all.
    }
  }
  return out;
}

/**
 * Scrolls a row of the tree into view and puts the focus on it, for keys to follow; found,
 * scrolled to and focused in one step in the page. The tree's first frames draw rows further
 * down, take them out and draw them again as new elements: an element handle from
 * `waitForSelector` can be of a row already gone, and focusing that does nothing. Once focused,
 * the tree must keep the row and its focus while it goes on drawing: a focus lost fails here.
 */
export async function focusRow(page, id) {
  await page.waitForFunction(
    (selector) => {
      const row = document.querySelector(selector);
      if (!row) return false;
      row.scrollIntoView({ block: 'center' });
      row.focus();
      return true;
    },
    { timeout: 30000 },
    `.tree .row[data-id="${id}"] .main`,
  );
  const focused = await page.evaluate(async () => {
    for (let i = 0; i < 3; i++) {
      await new Promise((done) => requestAnimationFrame(() => setTimeout(done)));
    }
    const active = document.activeElement;
    return active?.closest('.row')?.dataset.id ?? `no row: ${active?.tagName}`;
  });
  if (focused !== id) throw new Error(`the focus did not stay on row ${id}, it is on ${focused}`);
}

/**
 * In the open context menu, with the keys only: ↓ to `entry` (one that opens a list of
 * choices, such as "Sort windows ›"), Enter; the focus must then be on the list's first entry
 * (`first`); ↓ to `choice`, Enter. With `escapeFirst`, Esc in the list first, which must put
 * the focus back on `entry` with the menu open, then Enter again. Fails naming what had the
 * focus when an entry is not reached.
 */
export async function chooseByKeys(page, { entry, first, choice, escapeFirst = false }) {
  /** The label of the menu entry with the focus, else what has it. */
  const focused = () =>
    page.evaluate(() => {
      const active = document.activeElement;
      return active?.closest('.context-menu')
        ? active.querySelector('.label')?.textContent.trim()
        : `outside the menu: ${active?.tagName}`;
    });
  const reach = async (label) => {
    for (let i = 0; i < 30 && (await focused()) !== label; i++) {
      await page.keyboard.press('ArrowDown');
    }
    const at = await focused();
    if (at !== label) throw new Error(`"${label}" not reached by ↓, the focus is on: ${at}`);
  };
  await page.waitForSelector('.context-menu [role="menuitem"]', { timeout: 10000 });
  await reach(entry);
  await page.keyboard.press('Enter');
  await waitFor(async () => (await focused()) === first);
  if (escapeFirst) {
    await page.keyboard.press('Escape');
    await waitFor(async () => (await focused()) === entry);
    await page.keyboard.press('Enter');
    await waitFor(async () => (await focused()) === first);
  }
  await reach(choice);
  await page.keyboard.press('Enter');
}

/** Files below a folder, recursively. */
export function filesBelow(dir) {
  const out = [];
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      const path = join(d, name);
      let stat;
      try {
        stat = statSync(path);
      } catch {
        continue;
      }
      if (stat.isDirectory()) walk(path);
      else out.push(path);
    }
  };
  if (existsSync(dir)) walk(dir);
  return out;
}

/** Which files below a folder contain a text (as UTF-8 or UTF-16). */
export function filesContaining(dir, text) {
  const needles = [Buffer.from(text, 'utf8'), Buffer.from(text, 'utf16le')];
  return filesBelow(dir).filter((file) => {
    let data;
    try {
      data = readFileSync(file);
    } catch {
      return false;
    }
    return needles.some((n) => data.includes(n));
  });
}

/**
 * Drags rows of the tree with drag events made in the page (`window.__drag` there): the same
 * handlers run as for a mouse, in Chrome and in Firefox, and the browser itself does nothing
 * on its own (no scrolling at the edge of its own). Places are given as a share of the row's
 * height and pixels from its left edge.
 */
export async function syntheticDrag(page) {
  await page.evaluate(() => {
    let data;
    let source;
    const rowOf = (id) => {
      const row = document.querySelector(`.row[data-id="${id}"]`);
      if (!row) throw new Error(`no row ${id}`);
      return row;
    };
    const fire = (element, type, x, y, relatedTarget = null) =>
      element.dispatchEvent(
        new DragEvent(type, {
          bubbles: true,
          cancelable: true,
          composed: true,
          clientX: x,
          clientY: y,
          relatedTarget,
          dataTransfer: data,
        }),
      );
    const elementAt = (x, y) => {
      const element = document.elementFromPoint(x, y);
      if (!element) throw new Error(`nothing at ${x}, ${y}`);
      return element;
    };
    const at = (row, ratio, dx) => {
      const rect = row.getBoundingClientRect();
      return [rect.left + dx, rect.top + rect.height * ratio];
    };
    window.__drag = {
      start(id) {
        data = new DataTransfer();
        source = rowOf(id);
        fire(source, 'dragstart', ...at(source, 0.5, 60));
      },
      /** What the drag carries, for `enter` in another page. */
      carried: () => [...data.types].map((type) => [type, data.getData(type)]),
      /** A drag that started in another page comes over, with what it carries. */
      enter(items) {
        source = undefined;
        data = new DataTransfer();
        for (const [type, value] of items) data.setData(type, value);
      },
      over(id, ratio, dx = 60) {
        const row = rowOf(id);
        fire(row, 'dragover', ...at(row, ratio, dx));
      },
      /** Over whatever is at a point of the view. */
      overPoint(x, y) {
        const element = elementAt(x, y);
        fire(element, 'dragover', x, y);
        return element.tagName;
      },
      /** The pointer leaves a row for whatever is at a point (as the browser says it). */
      leaveTo(id, x, y) {
        fire(rowOf(id), 'dragleave', x, y, elementAt(x, y));
      },
      /** A drop on whatever is at a point of the view. */
      dropPoint(x, y) {
        const element = elementAt(x, y);
        fire(element, 'dragover', x, y);
        fire(element, 'drop', x, y);
        if (source?.isConnected) fire(source, 'dragend', 0, 0);
      },
      overElement(selector) {
        const element = document.querySelector(selector);
        const rect = element.getBoundingClientRect();
        fire(element, 'dragover', rect.left + 20, rect.top + rect.height / 2);
      },
      /** A drop on an element, also one that something else covers. */
      dropElement(selector) {
        const element = document.querySelector(selector);
        const rect = element.getBoundingClientRect();
        for (const type of ['dragover', 'drop']) {
          fire(element, type, rect.left + 20, rect.top + rect.height / 2);
        }
        if (source?.isConnected) fire(source, 'dragend', 0, 0);
      },
      drop(id, ratio, dx = 60) {
        const row = rowOf(id);
        // As the browser does: the place is taken at the drop's own point first.
        fire(row, 'dragover', ...at(row, ratio, dx));
        fire(row, 'drop', ...at(row, ratio, dx));
        if (source?.isConnected) fire(source, 'dragend', 0, 0);
      },
      end() {
        fire(source?.isConnected ? source : document.body, 'dragend', 0, 0);
      },
    };
  });
}
