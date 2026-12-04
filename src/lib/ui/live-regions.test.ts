import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * Status messages go to a live region that is in the page before its text: a region inserted
 * together with its text is often not read. Read from the source, as a lint would: a
 * `role="status"` right inside an `{#if}`, and a `<p class="message">` (the settings' result
 * line) without a role, are the two ways it went wrong.
 */
function svelteFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return svelteFiles(path);
    return entry.name.endsWith('.svelte') ? [path] : [];
  });
}

const files = svelteFiles('src').map((path) => ({ path, source: readFileSync(path, 'utf8') }));

describe('live regions', () => {
  it('finds the components', () => {
    expect(files.length).toBeGreaterThan(20);
  });

  it('no status region is created together with its text', () => {
    const found = files.flatMap(({ path, source }) =>
      [...source.matchAll(/\{#if [^}]*\}\s*<[a-z]+[^>]*\brole="status"/g)].map(
        (match) => `${path}: ${match[0].replace(/\s+/g, ' ')}`,
      ),
    );
    expect(found).toEqual([]);
  });

  it('every result line of the settings is a live region', () => {
    const found = files.flatMap(({ path, source }) =>
      [...source.matchAll(/<p\s+class="message"[^>]*>/g)]
        .filter((match) => !/\brole="(status|alert)"/.test(match[0]))
        .map((match) => `${path}: ${match[0].replace(/\s+/g, ' ')}`),
    );
    expect(found).toEqual([]);
  });

  it('would find both mistakes', () => {
    const inIf = '{#if message}\n  <p class="hint" role="status">{message}</p>\n{/if}';
    expect(/\{#if [^}]*\}\s*<[a-z]+[^>]*\brole="status"/.test(inIf)).toBe(true);
    const line = '<p class="message" class:error={x}>';
    expect(/<p\s+class="message"[^>]*>/.test(line) && !/\brole="/.test(line)).toBe(true);
  });
});
