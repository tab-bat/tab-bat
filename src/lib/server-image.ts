/**
 * Publishing the server's image (`.github/workflows/server-image.yml`, docs/RELEASING.md step
 * 7): the decisions between the registry and the signed build provenance. The workflow pushes
 * the image it built by its digest only, signs that digest, and only then this gives it the
 * version's tag. So a version tag always stands for an image that the run that built it signed,
 * and nothing is ever signed that was found in the registry: where such an image came from is
 * not known, and a provenance would claim that this repository built it.
 *
 * `scripts/server-image.mjs` runs the commands (`run`); here they are only put together and
 * their answers read. An answer that is neither "there" nor "not there" stops the run.
 */

/** What a command gave: its exit code and both outputs. */
export interface Answer {
  code: number;
  stdout: string;
  stderr: string;
}

export interface ImageDeps {
  run: (command: string, args: readonly string[]) => Answer;
  sleep: (ms: number) => Promise<void>;
}

/** The image a run is about. */
export interface ImageVersion {
  /** `ghcr.io/tab-bat/tab-bat-server` */
  image: string;
  version: string;
  /** `tab-bat/tab-bat` */
  repository: string;
}

/** The one workflow whose provenance counts. */
const WORKFLOW = '.github/workflows/server-image.yml';

/** How often a signature is looked for: just made, GitHub may not give it out yet. */
export const SIGNED_TRIES = 5;
export const SIGNED_WAIT_MS = 10_000;

const DIGEST = /^sha256:[0-9a-f]{64}$/;
const VERSION = /^(\d+)\.(\d+)\.(\d+)$/;
const VERSION_LABEL =
  '{{ index (index .Image "linux/amd64").Config.Labels "org.opencontainers.image.version" }}';

/** What the registry says about a tag, by a template; undefined when it has no such tag. */
function inspect({ run }: ImageDeps, ref: string, format: string): string | undefined {
  const { code, stdout, stderr } = run('docker', [
    'buildx',
    'imagetools',
    'inspect',
    ref,
    '--format',
    format,
  ]);
  if (code === 0) return stdout.trim();
  // Only the registry's plain "not found" for this very tag. No access, no answer or anything
  // else says nothing about it.
  if (stderr.trim().endsWith(`${ref}: not found`)) return undefined;
  throw new Error(`The registry did not say whether ${ref} is there: ${stderr.trim()}`);
}

/** The digest a tag points to; undefined when the registry has no such tag. */
export function digestOf(deps: ImageDeps, ref: string): string | undefined {
  const digest = inspect(deps, ref, '{{ .Manifest.Digest }}');
  if (digest !== undefined && !DIGEST.test(digest)) {
    throw new Error(`No digest for ${ref}: "${digest}"`);
  }
  return digest;
}

/**
 * Passes when the image carries a build provenance signed by the image workflow of this
 * repository, with `commit` one that names that commit as its source; else it throws.
 */
async function checkSigned(
  { run, sleep }: ImageDeps,
  { image, repository }: ImageVersion,
  digest: string,
  commit?: string,
): Promise<void> {
  const args = [
    'attestation',
    'verify',
    `oci://${image}@${digest}`,
    '--repo',
    repository,
    '--signer-workflow',
    `${repository}/${WORKFLOW}`,
    ...(commit === undefined ? [] : ['--source-digest', commit]),
  ];
  for (let tries = 1; ; tries++) {
    const { code, stderr } = run('gh', args);
    if (code === 0) return;
    if (tries === SIGNED_TRIES) throw new Error(stderr.trim());
    await sleep(SIGNED_WAIT_MS);
  }
}

/**
 * The digest of a version that is published already, or undefined when it is to be built. One
 * that is there without a valid signature stops the run: it is never signed afterwards.
 */
export async function publishedDigest(
  deps: ImageDeps,
  about: ImageVersion,
): Promise<string | undefined> {
  const ref = `${about.image}:${about.version}`;
  const digest = digestOf(deps, ref);
  if (digest === undefined) return undefined;
  try {
    await checkSigned(deps, about, digest);
  } catch (error) {
    throw new Error(
      `${ref} (${digest}) is in the registry, but its signed build provenance could not be ` +
        'verified. It is not signed now, as this run did not build it. See docs/RELEASING.md, ' +
        `step 7. ${(error as Error).message}`,
      { cause: error },
    );
  }
  return digest;
}

/**
 * Gives the image this run pushed and signed its version tag, so that it can be pulled by it.
 * Not before its provenance is there and names `commit`, and never over a tag that came
 * meanwhile.
 */
export async function tagVersion(
  deps: ImageDeps,
  about: ImageVersion,
  { digest, commit }: { digest: string; commit: string },
): Promise<void> {
  if (!DIGEST.test(digest)) throw new Error(`No digest of the image pushed: "${digest}"`);
  if (!commit) throw new Error('No commit the image was built from.');
  const ref = `${about.image}:${about.version}`;
  await checkSigned(deps, about, digest, commit);
  const there = digestOf(deps, ref);
  if (there !== undefined) {
    throw new Error(`${ref} came into the registry during this run (${there}); it stays as it is.`);
  }
  pointTo(deps, about.image, about.version, digest);
}

/** Points a tag to an image, and looks whether it does. */
function pointTo(deps: ImageDeps, image: string, tag: string, digest: string): void {
  const ref = `${image}:${tag}`;
  const { code, stderr } = deps.run('docker', [
    'buildx',
    'imagetools',
    'create',
    '--tag',
    ref,
    `${image}@${digest}`,
  ]);
  if (code !== 0) throw new Error(`${ref} could not be set: ${stderr.trim()}`);
  const now = digestOf(deps, ref);
  if (now !== digest) throw new Error(`${ref} points to ${now ?? 'nothing'}, not to ${digest}.`);
}

/** Whether version `a` is newer than `b`; what is no plain version is older than any. */
function newer(a: string, b: string): boolean {
  const [, ...left] = VERSION.exec(a) ?? [];
  const [, ...right] = VERSION.exec(b) ?? [];
  if (left.length === 0) return false;
  if (right.length === 0) return true;
  const at = left.findIndex((part, index) => part !== right[index]);
  return at >= 0 && Number(left[at]) > Number(right[at]);
}

/**
 * Moves the tags that follow a line of versions (`1.3`, `1`, `latest`) to this version, unless
 * they name a newer one already. Also for a version that was there before, so that a tag added
 * later, or not moved by a run that stopped, gets there. Gives a line about each.
 */
export function moveTags(
  deps: ImageDeps,
  { image, version }: ImageVersion,
  digest: string,
): string[] {
  const [, major, minor] = VERSION.exec(version) ?? [];
  if (major === undefined) throw new Error(`No plain version: "${version}"`);
  if (!DIGEST.test(digest)) throw new Error(`No digest of ${version}: "${digest}"`);
  return [`${major}.${minor}`, major, 'latest'].map((tag) => {
    const ref = `${image}:${tag}`;
    const there = digestOf(deps, ref);
    if (there === digest) return `${tag} is ${version} already.`;
    const current = there === undefined ? undefined : inspect(deps, ref, VERSION_LABEL);
    if (current !== undefined && newer(current, version)) {
      return `${tag} stays at ${current}, which is newer than ${version}.`;
    }
    pointTo(deps, image, tag, digest);
    return `${tag} now points to ${version} (was ${current ?? 'not there'}).`;
  });
}
