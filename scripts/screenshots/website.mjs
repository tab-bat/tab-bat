// The website output of the screenshots (scripts/screenshots.mjs): Tab-Bat's own views as
// they are, without caption, background or browser frame, at device pixel ratio 2, as PNG,
// straight into the website's sources: website/src/assets/screenshots/<language>/<theme>/
// (names and sizes: website/README.md, "Screenshots"). The website makes its AVIF and WebP
// files from them; the new pictures are committed with the change that needed them.
import { mkdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { takePictures } from './sample.mjs';

const outRoot = resolve('website/src/assets/screenshots');
const THEMES = ['light', 'dark'];

/**
 * The pictures in the order they are taken: the folding for `saved` stays, so it comes after
 * the views of the unfolded tree; the lists and the large tree come last, as they add to the
 * sample.
 */
const ORDER = [
  [
    'tree',
    'side-panel',
    'setup',
    'setup-finish',
    'settings',
    'storage-location',
    'context-menu',
    'window-menu',
    'backups',
    'clean-up',
  ],
  ['saved'],
  ['search', 'quick-list'],
  ['lists'],
  ['many-tabs'],
];

/** Takes the website pictures of one language and writes them into its folders. */
export async function websitePictures(chrome, lang) {
  const dir = join(outRoot, lang);
  rmSync(dir, { recursive: true, force: true });
  for (const theme of THEMES) mkdirSync(join(dir, theme), { recursive: true });
  console.log(`${lang}: building the tree and taking pictures …`);
  const plan = ORDER.flatMap((views) =>
    THEMES.flatMap((theme) =>
      views.map((view) => ({
        view,
        theme,
        file: join(dir, theme, `${view}.png`),
        webp: false,
      })),
    ),
  );
  await takePictures(chrome, lang, plan);
  console.log(`${lang}: done in ${dir}`);
}
