/**
 * The server's version follows the releases that change it, so that a server can be told
 * from an older one (`release` in /v1/health). A change of the server is a line in the
 * changelog that starts with "Server:", "Tab-Bat server:" or "The Tab-Bat server:"; the
 * server's version must be at least the newest version with such a line.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const SERVER = join(import.meta.dirname, '..');

/** A version as numbers, for comparing: "0.48.10" → [0, 48, 10]. */
function parts(version: string): number[] {
  return version.split('.').map(Number);
}

function compare(a: string, b: string): number {
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

const SERVER_LINE = /^- (?:The )?(?:Tab-Bat )?[Ss]erver:/;

/**
 * The newest version whose changelog entry has a line about the server. A heading names a
 * version or a range ("0.37.1 to 0.37.15"); the last version of a range counts.
 */
function newestServerChange(changelog: string): string | undefined {
  let version: string | undefined;
  let newest: string | undefined;
  for (const line of changelog.split(/\r?\n/)) {
    const heading = /^## (?:[\d.]+ to )?(\d+\.\d+\.\d+)\b/.exec(line);
    if (heading) version = heading[1];
    else if (version && SERVER_LINE.test(line)) {
      if (newest === undefined || compare(version, newest) > 0) newest = version;
    }
  }
  return newest;
}

describe('server version', () => {
  it('finds the newest changelog entry about the server', () => {
    const changelog = [
      '# Changelog',
      '## 0.48.11 – 2026-11-25',
      '- The tree: a fix. The server is mentioned here, not first.',
      '## 0.48.10 – 2026-11-25',
      '- The Tab-Bat server: fixes.',
      '## 0.37.1 to 0.37.15 – 2026-10-01',
      '- Server: older.',
    ].join('\n');
    assert.equal(newestServerChange(changelog), '0.48.10');
    assert.equal(newestServerChange('## 0.37.1 to 0.37.15\n- Tab-Bat server: x'), '0.37.15');
    assert.equal(newestServerChange('## 1.0.0\n- Nothing about it'), undefined);
    assert.ok(compare('0.48.10', '0.48.9') > 0 && compare('1.0', '1.0.0') === 0);
  });

  it('is at least the newest release that changed the server', () => {
    const pkg = JSON.parse(readFileSync(join(SERVER, 'package.json'), 'utf8')) as {
      version: string;
    };
    const lock = JSON.parse(readFileSync(join(SERVER, 'package-lock.json'), 'utf8')) as {
      version: string;
      packages: Record<string, { version?: string }>;
    };
    assert.equal(lock.version, pkg.version, 'run npm install --package-lock-only in server/');
    assert.equal(lock.packages['']?.version, pkg.version);
    const newest = newestServerChange(readFileSync(join(SERVER, '..', 'CHANGELOG.md'), 'utf8'));
    assert.ok(newest, 'the changelog names server changes');
    assert.ok(
      compare(pkg.version, newest) >= 0,
      `server/package.json says ${pkg.version}, but ${newest} changed the server`,
    );
  });
});
