import { describe, expect, it } from 'vitest';
import { protection } from './protection';

const none = { downloadBackup: false, localFolder: false, webdav: false, server: false };

describe('what the backups protect against', () => {
  it('only the browser: a mistake, nothing more', () => {
    expect(protection(none)).toEqual({ mistake: 'yes', reinstall: 'no', deviceLoss: 'no' });
  });
  it('a file on this disk: a new browser yes, the device lost only if it is copied away', () => {
    expect(protection({ ...none, downloadBackup: true })).toEqual({
      mistake: 'yes',
      reinstall: 'yes',
      deviceLoss: 'maybe',
    });
    expect(protection({ ...none, localFolder: true }).deviceLoss).toBe('maybe');
  });
  it('another machine: everything', () => {
    for (const where of [{ webdav: true }, { server: true }]) {
      expect(protection({ ...none, ...where })).toEqual({
        mistake: 'yes',
        reinstall: 'yes',
        deviceLoss: 'yes',
      });
    }
  });
});
