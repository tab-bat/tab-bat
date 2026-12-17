/**
 * The steps of `.github/workflows/server-image.yml` around the build and the signing. The rules
 * are in `src/lib/server-image.ts`, with their tests; this script only runs the commands
 * (`docker buildx imagetools`, `gh attestation verify`) and writes the job's outputs.
 *
 *   node scripts/server-image.mjs published   is the version there, and signed? (skip, digest)
 *   node scripts/server-image.mjs tag         the version's tag for the image pushed and signed
 *   node scripts/server-image.mjs move        the tags of the major and minor version, latest
 *
 * It reads IMAGE, VERSION and GITHUB_REPOSITORY, `tag` and `move` DIGEST, `tag` REVISION.
 */
import { spawnSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { moveTags, publishedDigest, tagVersion } from '../src/lib/server-image.ts';

const { IMAGE, VERSION, GITHUB_REPOSITORY, DIGEST, REVISION, GITHUB_OUTPUT } = process.env;

function run(command, args) {
  const { status, stdout, stderr, error } = spawnSync(command, args, { encoding: 'utf8' });
  if (error) throw error;
  return { code: status ?? 1, stdout, stderr };
}

const deps = { run, sleep };
const about = { image: IMAGE, version: VERSION, repository: GITHUB_REPOSITORY };

const steps = {
  async published() {
    const digest = await publishedDigest(deps, about);
    if (digest !== undefined) {
      console.log(
        `::notice::${IMAGE}:${VERSION} is published and signed: this release did not change the server.`,
      );
    }
    const outputs = `skip=${digest !== undefined}\ndigest=${digest ?? ''}\n`;
    if (GITHUB_OUTPUT) appendFileSync(GITHUB_OUTPUT, outputs);
    else console.log(outputs.trim());
  },
  async tag() {
    await tagVersion(deps, about, { digest: DIGEST ?? '', commit: REVISION ?? '' });
    console.log(`::notice::${IMAGE}:${VERSION} is published: ${DIGEST}, built from ${REVISION}.`);
  },
  move() {
    for (const line of moveTags(deps, about, DIGEST ?? '')) console.log(line);
  },
};

const step = process.argv[2] ?? '';
try {
  if (!IMAGE || !VERSION || !GITHUB_REPOSITORY) {
    throw new Error('IMAGE, VERSION or GITHUB_REPOSITORY is missing.');
  }
  if (!Object.hasOwn(steps, step)) throw new Error(`Which step? ${Object.keys(steps).join(', ')}`);
  await steps[step]();
} catch (error) {
  // One line: a line break would end GitHub's error message.
  console.log(`::error::${String(error.message).replace(/\s+/g, ' ')}`);
  process.exitCode = 1;
}
