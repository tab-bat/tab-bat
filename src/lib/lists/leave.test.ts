import { describe, expect, it } from 'vitest';
import {
  LEAVE_PASSPHRASE_MIN,
  leaveCopyFileName,
  leaveWithCopy,
  passphraseFits,
  type LeaveCopy,
} from './leave';

/** The steps of leaving, recorded; each can be made to fail or to say no. */
function steps({
  saveFails = false,
  saved = true,
  exportFails = false,
}: { saveFails?: boolean; saved?: boolean; exportFails?: boolean } = {}) {
  const done: string[] = [];
  return {
    done,
    steps: {
      exportCopy: (copy: Exclude<LeaveCopy, { mode: 'none' }>) => {
        done.push(`export:${copy.mode}`);
        return exportFails ? Promise.reject(new Error('export')) : Promise.resolve('file');
      },
      save: (data: string) => {
        done.push(`save:${data}`);
        if (saveFails) throw new Error('download failed');
      },
      confirmSaved: () => {
        done.push('confirm');
        return Promise.resolve(saved);
      },
      leave: () => {
        done.push('leave');
        return Promise.resolve();
      },
    },
  };
}

const sealed: LeaveCopy = { mode: 'passphrase', passphrase: 'long enough' };

describe('leaving a private list with a copy', () => {
  it('leaves only after the copy is offered and the user says it is saved', async () => {
    const t = steps();
    expect(await leaveWithCopy(sealed, t.steps)).toBe('left');
    expect(t.done).toEqual(['export:passphrase', 'save:file', 'confirm', 'leave']);
  });

  it('keeps the list when the user does not confirm the file is saved', async () => {
    const t = steps({ saved: false });
    expect(await leaveWithCopy({ mode: 'plain' }, t.steps)).toBe('kept');
    expect(t.done).not.toContain('leave');
  });

  it('keeps the list when the copy cannot be made or offered', async () => {
    const failing = steps({ saveFails: true });
    await expect(leaveWithCopy(sealed, failing.steps)).rejects.toThrow('download failed');
    expect(failing.done).not.toContain('leave');
    const unexported = steps({ exportFails: true });
    await expect(leaveWithCopy(sealed, unexported.steps)).rejects.toThrow('export');
    expect(unexported.done).toEqual(['export:passphrase']);
  });

  it('without a copy, leaves at once', async () => {
    const t = steps();
    expect(await leaveWithCopy({ mode: 'none' }, t.steps)).toBe('left');
    expect(t.done).toEqual(['leave']);
  });
});

describe('the copy', () => {
  it('gets a file name that does not tell the list', () => {
    expect(leaveCopyFileName(new Date(2026, 10, 4, 15, 30))).toBe(
      'tab-bat-private-list-2026-11-04-1530.json',
    );
  });

  it('needs a passphrase of a minimum length', () => {
    expect(passphraseFits('')).toBe(false);
    expect(passphraseFits('x'.repeat(LEAVE_PASSPHRASE_MIN - 1))).toBe(false);
    expect(passphraseFits('x'.repeat(LEAVE_PASSPHRASE_MIN))).toBe(true);
  });
});
