/**
 * What the backups set up protect against, for one line under Backup: a mistake
 * (undo, the backups in the browser), a new installation of the browser (a file outside
 * it), losing the device (a copy on another machine). "maybe": a local folder or the
 * download folder protects only if something copies it elsewhere (OneDrive, Syncthing …).
 */
export type Cover = 'yes' | 'maybe' | 'no';

export interface Protection {
  mistake: Cover;
  reinstall: Cover;
  deviceLoss: Cover;
}

export function protection(setup: {
  /** Backups into the download folder. */
  downloadBackup: boolean;
  /** A local folder as storage location. */
  localFolder: boolean;
  /** WebDAV as storage location. */
  webdav: boolean;
  /** The Tab-Bat server. */
  server: boolean;
}): Protection {
  const elsewhere = setup.webdav || setup.server;
  const onDisk = setup.localFolder || setup.downloadBackup;
  return {
    // Undo and the backups in the browser are always there.
    mistake: 'yes',
    reinstall: elsewhere || onDisk ? 'yes' : 'no',
    deviceLoss: elsewhere ? 'yes' : onDisk ? 'maybe' : 'no',
  };
}
