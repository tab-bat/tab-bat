// Runs the extension's src/lib/i18n/messages/news.ts as it is at a commit and gives its default
// export: the news messages of every language. Used by texts.mjs; tested in the extension's
// src/lib/website-texts.test.ts, in a Node of its own as here.
//
// Node strips its types. It runs in a folder of its own with stand-ins for what it may import
// (NEWS_STAND_INS in src/lib/website-texts.ts), so that it never reaches the rest of the
// extension; an import it gains later fails here, loudly.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { NEWS_MODULE, NEWS_STAND_INS } from '../../src/lib/website-texts.ts';

/** The messages of news.ts, from its source text. */
export async function newsMessages(source) {
  const dir = mkdtempSync(path.join(tmpdir(), 'tab-bat-news-'));
  try {
    const files = { ...NEWS_STAND_INS, [NEWS_MODULE]: source };
    for (const [name, content] of Object.entries(files)) {
      const file = path.join(dir, name);
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, content);
    }
    const module = await import(pathToFileURL(path.join(dir, NEWS_MODULE)).href);
    return module.default;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
