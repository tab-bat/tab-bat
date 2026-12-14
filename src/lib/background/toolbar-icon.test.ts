import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { readdirSync, readFileSync } from 'node:fs';
import { iconToStore, markOf, storedIconItem, type StoredIcon } from '../icon-mark';
import { shownProfile, type ShownProfile } from '../profile';
import { profileSetting } from '../settings';
import {
  createToolbarIcon,
  followToolbarIcon,
  iconMarkedItem,
  type ToolbarIconDeps,
} from './toolbar-icon';

/** The icon's writes, and the session's flag as a background before this one may have left it. */
function fakes({ marked = false as boolean | 'unreadable' } = {}) {
  const state = {
    written: [] as string[],
    logged: [] as string[],
    fail: false,
    marked,
  };
  const write = (what: string) => {
    if (state.fail) return Promise.reject(new Error('gone'));
    state.written.push(what);
    return Promise.resolve();
  };
  const deps: ToolbarIconDeps = {
    setMarked: (icon) => write(`${icon.mark.letter} ${NAMES[icon.mark.fill] ?? icon.mark.fill}`),
    setPlain: () => write('plain'),
    marked: {
      read: () =>
        state.marked === 'unreadable'
          ? Promise.reject(new Error('no session'))
          : Promise.resolve(state.marked),
      write: (on) => {
        state.written.push(`flag ${on}`);
        state.marked = on;
        return Promise.resolve();
      },
    },
    log: (kind) => void state.logged.push(kind),
  };
  return { state, icon: createToolbarIcon(deps) };
}

const workProfile = shownProfile({ show: true, name: 'Work', color: 'red' }) as ShownProfile;
const homeProfile = shownProfile({ show: true, name: 'Home', color: 'green' }) as ShownProfile;
const blueProfile = shownProfile({ show: true, name: 'Work', color: 'blue' }) as ShownProfile;
/** The colors by their icon fill, to name them in what was written. */
const NAMES: Record<string, string> = {
  [workProfile.color.icon.fill]: 'red',
  [homeProfile.color.icon.fill]: 'green',
  [blueProfile.color.icon.fill]: 'blue',
};
/** The icon a page drew for a profile (its pixels do not matter here). */
const drawnFor = (profile: ShownProfile): StoredIcon =>
  iconToStore(markOf(profile), {
    16: new Uint8Array(16 * 16 * 4),
    32: new Uint8Array(32 * 32 * 4),
  });
const work = drawnFor(workProfile);
const home = drawnFor(homeProfile);

describe('the toolbar icon', () => {
  it('writes nothing while the profile was never shown: off changes nothing', async () => {
    const { state, icon } = fakes();
    await icon.changed(undefined);
    expect(state.written).toEqual([]);
  });

  it('marks the icon when shown, and puts the plain one back when no longer shown', async () => {
    const { state, icon } = fakes();
    await icon.changed(work);
    await icon.changed(drawnFor(workProfile));
    await icon.changed(home);
    await icon.changed(undefined);
    expect(state.written).toEqual([
      'flag true',
      'W red',
      'flag true',
      'H green',
      'plain',
      'flag false',
    ]);
    expect(state.marked).toBe(false);
  });

  it('a background started after the letter was set writes the plain icon when off', async () => {
    const { state, icon } = fakes({ marked: true });
    await icon.changed(undefined);
    expect(state.written).toEqual(['plain', 'flag false']);
  });

  it('a session flag it cannot read counts as the letter maybe being there', async () => {
    const { state, icon } = fakes({ marked: 'unreadable' });
    await icon.changed(undefined);
    expect(state.written).toEqual(['plain', 'flag false']);
  });

  it('writes one change after another, the last one last', async () => {
    const { state, icon } = fakes();
    void icon.changed(work);
    void icon.changed(home);
    await icon.changed(undefined);
    expect(state.written.filter((w) => !w.startsWith('flag'))).toEqual([
      'W red',
      'H green',
      'plain',
    ]);
  });

  it('after a failed write, writes the same look again with the next change', async () => {
    const { state, icon } = fakes();
    state.fail = true;
    await icon.changed(work);
    expect(state.logged).toEqual(['toolbar-icon-error']);
    state.fail = false;
    await icon.changed(work);
    expect(state.written.filter((w) => !w.startsWith('flag'))).toEqual(['W red']);
  });
});

describe('followToolbarIcon', () => {
  beforeEach(() => fakeBrowser.reset());
  const follow = (icon: ReturnType<typeof fakes>['icon']) =>
    followToolbarIcon(icon, () => undefined);

  it('sets the icon a page stored for the profile as shown, as checked', async () => {
    const { state, icon } = fakes();
    await profileSetting.setValue({ show: true, name: 'Work', color: 'red' });
    await storedIconItem.setValue(work);
    follow(icon);
    const icons = () => state.written.filter((w) => !w.startsWith('flag'));
    await expect.poll(icons).toEqual(['W red']);
    // Switched off: the plain icon; the name stays stored.
    await profileSetting.setValue({ show: false, name: 'Work', color: 'red' });
    await expect.poll(icons).toEqual(['W red', 'plain']);
    // A damaged color falls back to the first one: plain until a page drew that one.
    await profileSetting.setValue({ show: true, name: 'Work', color: 42 });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(icons()).toEqual(['W red', 'plain']);
    await storedIconItem.setValue(drawnFor(blueProfile));
    await expect.poll(icons).toEqual(['W red', 'plain', 'W blue']);
  });

  it('no icon drawn yet for the profile: plain until a page stores one', async () => {
    const { state, icon } = fakes();
    await profileSetting.setValue({ show: true, name: 'Home', color: 'green' });
    await storedIconItem.setValue(work);
    follow(icon);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(state.written).toEqual([]);
    await storedIconItem.setValue(home);
    await expect.poll(() => state.written).toEqual(['flag true', 'H green']);
  });

  it('drops a read that ends after a change was seen', async () => {
    const { state, icon } = fakes();
    await storedIconItem.setValue(home);
    await profileSetting.setValue({ show: true, name: 'Work', color: 'red' });
    follow(icon);
    // Changed before the first read has answered.
    await profileSetting.setValue({ show: true, name: 'Home', color: 'green' });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(state.written.filter((w) => !w.startsWith('flag'))).toEqual(['H green']);
  });

  it('a setting it cannot read is logged, the icon stays', async () => {
    const { state, icon } = fakes();
    const logged: string[] = [];
    const read = storedIconItem.getValue;
    storedIconItem.getValue = () => Promise.reject(new Error('gone'));
    try {
      followToolbarIcon(icon, (kind) => void logged.push(kind));
      await expect.poll(() => logged).toEqual(['toolbar-icon-error']);
      expect(state.written).toEqual([]);
    } finally {
      storedIconItem.getValue = read;
    }
  });

  it('keeps its flag in the session only', () => {
    expect(iconMarkedItem.key).toBe('session:profileIconMarked');
  });
});

/** The modules the service worker runs: the background entry and all it imports, of ours. */
function workerModules(): Map<string, string> {
  const seen = new Map<string, string>();
  const resolveFrom = (from: string, spec: string): string | undefined => {
    let base: string;
    if (spec.startsWith('@/')) base = `src/${spec.slice(2)}`;
    else if (spec.startsWith('.')) {
      const parts = from.split('/').slice(0, -1);
      for (const part of spec.split('/')) {
        if (part === '..') parts.pop();
        else if (part !== '.') parts.push(part);
      }
      base = parts.join('/');
    } else return undefined;
    for (const file of [`${base}.ts`, `${base}/index.ts`, base]) {
      try {
        readFileSync(file);
        return file;
      } catch {
        // ignore: not this form of the path.
      }
    }
    return undefined;
  };
  const visit = (file: string) => {
    if (seen.has(file)) return;
    const source = readFileSync(file, 'utf8');
    seen.set(file, source);
    for (const [, spec] of source.matchAll(/^\s*(?:import|export)\b[^'"]*?from\s+'([^']+)'/gm)) {
      const found = resolveFrom(file, spec!);
      if (found) visit(found);
    }
    for (const [, spec] of source.matchAll(/^\s*import\s+'([^']+)'/gm)) {
      const found = resolveFrom(file, spec!);
      if (found) visit(found);
    }
  };
  visit('src/entrypoints/background.ts');
  return seen;
}

describe('the service worker draws no text', () => {
  it('no module it runs touches a canvas or measures text', () => {
    const modules = workerModules();
    expect(modules.has('src/lib/background/tracker.ts')).toBe(true);
    expect(modules.has('src/lib/background/toolbar-icon.ts')).toBe(true);
    for (const [file, source] of modules) {
      const code = source.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
      expect(code, file).not.toMatch(/OffscreenCanvas|measureText|fillText|getContext\(/);
      // A module loaded later is not followed here: none at all (prettier writes `import(`).
      expect(code, file).not.toMatch(/\bimport\(/);
    }
    expect([...modules.keys()]).not.toContain('src/lib/profile-icon.ts');
  });

  it('no code of Tab-Bat measures or draws text on a canvas, the pages neither', () => {
    // It can hang the thread at a browser start; the mark's letter is an SVG image instead.
    const files = readdirSync('src', { recursive: true, encoding: 'utf8' })
      .map((file) => `src/${file.replaceAll('\\', '/')}`)
      .filter((file) => /\.(ts|svelte)$/.test(file) && !/\.test\.ts$/.test(file));
    expect(files).toContain('src/lib/profile-icon.ts');
    for (const file of files) {
      const code = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
      expect(code, file).not.toMatch(/\.(measureText|fillText|strokeText)\b/);
    }
  });

  it('the start never waits for the icon: it follows in a task after the start', () => {
    const source = readFileSync('src/lib/background/tracker.ts', 'utf8');
    const start = source.indexOf('store = await TreeStore.open();');
    const follow = source.indexOf('enqueue(() => followToolbarIcon(toolbarIcon, log));');
    expect(start).toBeGreaterThan(0);
    expect(follow).toBeGreaterThan(start);
    expect(source.match(/followToolbarIcon\(/g)).toHaveLength(1);
    expect(source).not.toMatch(/await[^;]*(toolbarIcon|followToolbarIcon)\b/);
  });
});
