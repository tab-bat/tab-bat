import { describe, expect, it } from 'vitest';
import {
  digestOf,
  moveTags,
  publishedDigest,
  SIGNED_TRIES,
  SIGNED_WAIT_MS,
  tagVersion,
  type Answer,
} from './server-image';

const IMAGE = 'ghcr.io/tab-bat/tab-bat-server';
const about = { image: IMAGE, version: '1.4.0', repository: 'tab-bat/tab-bat' };
const digest = (letter: string) => `sha256:${letter.repeat(64)}`;
const BUILT = digest('b');
const OTHER = digest('c');
const COMMIT = '7858cb26';

/** A registry and GitHub's attestations, answering as `docker buildx` and `gh` do. */
function registry({
  tags = {},
  signed = {},
  versions = {},
}: {
  /** Tag → digest. */
  tags?: Record<string, string>;
  /** Digest → the commit its provenance names. */
  signed?: Record<string, string>;
  /** Digest → the version in its label. */
  versions?: Record<string, string>;
} = {}) {
  const state = {
    tags: new Map(Object.entries(tags)),
    signed: new Map(Object.entries(signed)),
    /** Instead of an answer of `imagetools inspect`. */
    inspect: undefined as Answer | undefined,
    /** `imagetools create` writes another manifest than the one asked for. */
    createsOther: false,
    created: [] as string[],
    waits: [] as number[],
    onVerify: undefined as (() => void) | undefined,
  };
  const ok = (stdout = ''): Answer => ({ code: 0, stdout: `${stdout}\n`, stderr: '' });
  const failed = (stderr: string): Answer => ({ code: 1, stdout: '', stderr: `${stderr}\n` });
  const run = (command: string, args: readonly string[]): Answer => {
    if (command === 'gh') {
      state.onVerify?.();
      expect(args).toContain('--signer-workflow');
      expect(args).toContain('tab-bat/tab-bat/.github/workflows/server-image.yml');
      const commit = state.signed.get(args[2]!.split('@')[1]!);
      const asked = args.includes('--source-digest') ? args.at(-1) : undefined;
      return commit !== undefined && (asked === undefined || asked === commit)
        ? ok()
        : failed('Error: no attestations found');
    }
    expect([command, ...args.slice(0, 2)]).toEqual(['docker', 'buildx', 'imagetools']);
    if (args[2] === 'create') {
      const tag = args[4]!.slice(IMAGE.length + 1);
      state.created.push(tag);
      state.tags.set(tag, state.createsOther ? OTHER : args[5]!.split('@')[1]!);
      return ok();
    }
    if (state.inspect) return state.inspect;
    const ref = args[3]!;
    const found = state.tags.get(ref.slice(IMAGE.length + 1));
    if (found === undefined) return failed(`ERROR: ${ref}: not found`);
    return ok(args[5]!.includes('Labels') ? (versions[found] ?? '') : found);
  };
  const sleep = (ms: number) => {
    state.waits.push(ms);
    return Promise.resolve();
  };
  return { ...state, state, deps: { run, sleep } };
}

describe('digestOf', () => {
  it('knows a tag that is there and one that is not', () => {
    const { deps } = registry({ tags: { '1.4.0': BUILT } });
    expect(digestOf(deps, `${IMAGE}:1.4.0`)).toBe(BUILT);
    expect(digestOf(deps, `${IMAGE}:1.5.0`)).toBeUndefined();
  });

  it('takes no other failure for "not there"', () => {
    const { deps, state } = registry();
    for (const stderr of [
      'ERROR: failed to authorize: 403 Forbidden',
      'ERROR: failed to do request: dial tcp: lookup ghcr.io: no such host',
      // About something else than the tag asked for.
      'ERROR: builder "x": not found',
      '',
    ]) {
      state.inspect = { code: 1, stdout: '', stderr };
      expect(() => digestOf(deps, `${IMAGE}:1.4.0`), stderr).toThrow('did not say whether');
    }
  });

  it('stops on an answer without a digest', () => {
    const { deps, state } = registry();
    state.inspect = { code: 0, stdout: '<no value>\n', stderr: '' };
    expect(() => digestOf(deps, `${IMAGE}:1.4.0`)).toThrow('No digest for');
  });
});

describe('publishedDigest', () => {
  it('says that a version is to be built', async () => {
    await expect(publishedDigest(registry().deps, about)).resolves.toBeUndefined();
  });

  it('gives the digest of a version that is there and signed, by any commit', async () => {
    const { deps } = registry({ tags: { '1.4.0': BUILT }, signed: { [BUILT]: 'older' } });
    await expect(publishedDigest(deps, about)).resolves.toBe(BUILT);
  });

  it('stops on a version that is there without a signature', async () => {
    const { deps, waits } = registry({ tags: { '1.4.0': OTHER } });
    await expect(publishedDigest(deps, about)).rejects.toThrow(
      /could not be verified\. It is not signed now.*no attestations found/,
    );
    expect(waits).toEqual(Array(SIGNED_TRIES - 1).fill(SIGNED_WAIT_MS));
  });
});

describe('tagVersion', () => {
  const pushed = { digest: BUILT, commit: COMMIT };

  it('tags the image the run pushed and signed', async () => {
    const { deps, state } = registry({ signed: { [BUILT]: COMMIT } });
    await tagVersion(deps, about, pushed);
    expect(state.tags.get('1.4.0')).toBe(BUILT);
  });

  it('waits for a signature that is not given out yet', async () => {
    const { deps, state } = registry();
    let asked = 0;
    state.onVerify = () => {
      if (++asked === 3) state.signed.set(BUILT, COMMIT);
    };
    await tagVersion(deps, about, pushed);
    expect(state.waits).toHaveLength(2);
    expect(state.created).toEqual(['1.4.0']);
  });

  it('tags nothing unsigned, and nothing whose provenance names another commit', async () => {
    for (const signed of [{}, { [BUILT]: 'another' }]) {
      const { deps, state } = registry({ signed });
      await expect(tagVersion(deps, about, pushed)).rejects.toThrow('no attestations found');
      expect(state.created).toEqual([]);
    }
  });

  it('leaves a version alone that came meanwhile', async () => {
    const { deps, state } = registry({
      tags: { '1.4.0': OTHER },
      signed: { [BUILT]: COMMIT },
    });
    await expect(tagVersion(deps, about, pushed)).rejects.toThrow('stays as it is');
    expect(state.created).toEqual([]);
  });

  it('stops when the tag then points to something else', async () => {
    const { deps, state } = registry({ signed: { [BUILT]: COMMIT } });
    state.createsOther = true;
    await expect(tagVersion(deps, about, pushed)).rejects.toThrow('points to');
  });

  it('stops when the tag cannot be set', async () => {
    const { deps } = registry({ signed: { [BUILT]: COMMIT } });
    const run: typeof deps.run = (command, args) =>
      args[2] === 'create' ? { code: 1, stdout: '', stderr: 'denied' } : deps.run(command, args);
    await expect(tagVersion({ ...deps, run }, about, pushed)).rejects.toThrow(
      'could not be set: denied',
    );
  });

  it('does nothing without a digest or a commit', async () => {
    const { deps, state } = registry({ signed: { [BUILT]: COMMIT } });
    await expect(tagVersion(deps, about, { digest: '', commit: COMMIT })).rejects.toThrow('digest');
    await expect(tagVersion(deps, about, { digest: BUILT, commit: '' })).rejects.toThrow('commit');
    expect(state.created).toEqual([]);
  });
});

describe('moveTags', () => {
  it('sets the tags that are not there, and moves the older ones', () => {
    const { deps, state } = registry({
      tags: { '1': OTHER, latest: OTHER },
      versions: { [OTHER]: '1.3.9' },
    });
    expect(moveTags(deps, about, BUILT)).toEqual([
      '1.4 now points to 1.4.0 (was not there).',
      '1 now points to 1.4.0 (was 1.3.9).',
      'latest now points to 1.4.0 (was 1.3.9).',
    ]);
    expect([...state.tags.values()]).toEqual([BUILT, BUILT, BUILT]);
  });

  it('takes no tag back from a newer version, by numbers', () => {
    const { deps, state } = registry({
      tags: { '1.4': OTHER, '1': OTHER, latest: OTHER },
      versions: { [OTHER]: '1.10.0' },
    });
    expect(moveTags(deps, about, BUILT)[2]).toBe(
      'latest stays at 1.10.0, which is newer than 1.4.0.',
    );
    expect(state.created).toEqual([]);
  });

  it('leaves tags that are right, and goes by the image, not by the version it says it is', () => {
    const { deps, state } = registry({
      tags: { '1.4': BUILT, '1': BUILT, latest: OTHER },
      versions: { [OTHER]: '1.4.0' },
    });
    expect(moveTags(deps, about, BUILT).slice(0, 2)).toEqual([
      '1.4 is 1.4.0 already.',
      '1 is 1.4.0 already.',
    ]);
    expect(state.created).toEqual(['latest']);
  });

  it('moves a tag from an image without a version', () => {
    const { deps, state } = registry({ tags: { '1.4': BUILT, '1': BUILT, latest: OTHER } });
    moveTags(deps, about, BUILT);
    expect(state.tags.get('latest')).toBe(BUILT);
  });

  it('moves nothing while the registry does not answer, or without a version or digest', () => {
    const { deps, state } = registry();
    expect(() => moveTags(deps, about, '')).toThrow('No digest');
    expect(() => moveTags(deps, { ...about, version: 'main' }, BUILT)).toThrow('No plain version');
    state.inspect = { code: 1, stdout: '', stderr: 'ERROR: 503' };
    expect(() => moveTags(deps, about, BUILT)).toThrow('did not say whether');
    expect(state.created).toEqual([]);
  });
});
