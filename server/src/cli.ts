/**
 * Looking after a Tab-Bat server from the command line, next to the running server:
 *
 *   tab-bat-server stats                 lists, devices, backups, the newest backup of the server
 *   tab-bat-server delete-list <id>      a list with its events
 *   tab-bat-server delete-device <id>    a device's note and its backups
 *   tab-bat-server compact               gives the space of deleted data back to the disk
 *   tab-bat-server backup <file>         a copy of the data to a new file, while it runs
 *   tab-bat-server restore <file>        a backup in the place of the data, server stopped
 *
 * Deleting and restoring ask first; `--yes` skips the question. The data file is DATA, as for the server.
 */
import { existsSync, statSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { deleteDevice, deleteList, stats } from './admin.ts';
import { backupFolder, listBackups } from './backups.ts';
import { restoreReport } from './restore.ts';
import { Store, StoreError } from './store.ts';

const args = process.argv.slice(2).filter((arg) => arg !== '--yes');
const yes = process.argv.includes('--yes');
const [command, id] = args;
const file = process.env.DATA ?? './data/tab-bat.sqlite';

const kb = (bytes: number) => `${(bytes / 1024).toFixed(1)} KB`;
const time = (at: number | undefined) =>
  at ? new Date(at).toISOString().slice(0, 16).replace('T', ' ') : '–';

async function confirm(question: string): Promise<boolean> {
  if (yes) return true;
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question(`${question} [y/N] `);
  rl.close();
  return /^(y|yes)$/i.test(answer.trim());
}

function usage(): never {
  console.log(`Tab-Bat server: administration

  stats                 Lists, devices, backups and the server's newest backup
  delete-list <id>      Delete a list with its events
  delete-device <id>    Delete a device's note and backups
  compact               Give the space of deleted data back to the disk
  backup <file>         Copy the data to a new file (also while the server runs)
  restore <file>        Put a backup in the place of the data (stop the server first)

Deleting and restoring ask first; --yes skips the question. File: DATA (now ${file}).`);
  process.exit(command ? 1 : 0);
}

const COMMANDS = ['stats', 'delete-list', 'delete-device', 'compact', 'backup', 'restore'];
if (!COMMANDS.includes(command ?? '')) usage();
// Restoring comes before the data file is opened: it may be broken, or not there at all.
if (command === 'restore') {
  if (!id) usage();
  const sure = await confirm(
    `Replace the data in ${file} with the backup ${id}? What is there now is kept next to it.`,
  );
  if (sure) {
    const done = restoreReport(file, id);
    for (const line of done.lines) (done.ok ? console.log : console.error)(line);
    process.exitCode = done.ok ? 0 : 1;
  }
  process.exit();
}
// A wrong DATA must not make an empty database and show empty statistics.
if (!existsSync(file)) {
  console.error(`No file ${file}. DATA points to the server's file.`);
  process.exit(1);
}
let store: Store;
try {
  store = new Store(file);
} catch (error) {
  if (!(error instanceof StoreError)) throw error;
  console.error(error.message);
  process.exit(1);
}
try {
  switch (command) {
    case 'stats': {
      const s = stats(store);
      console.log(`File: ${file} (${kb(statSync(file).size)})\n`);
      console.log(`Lists (${s.lists.length}):`);
      for (const list of s.lists) {
        console.log(
          `  ${list.id}  ${list.events} events (${kb(list.eventBytes)}), files ${kb(list.fileBytes)}, last ${time(list.lastEvent)}`,
        );
      }
      console.log(`\nDevices (${s.devices.length}):`);
      for (const device of s.devices) console.log(`  ${device.id}  last ${time(device.lastWrite)}`);
      console.log(`\nThe devices' backups (${s.backups.length} devices):`);
      for (const b of s.backups) {
        console.log(`  ${b.device}  ${b.files} files (${kb(b.bytes)}), last ${time(b.last)}`);
      }
      const folder = backupFolder(file);
      const own = listBackups(folder);
      console.log(`\nThe server's backups (${own.length} in ${folder}):`);
      if (own[0]) {
        const total = own.reduce((all, b) => all + b.bytes, 0);
        console.log(`  newest ${own[0].name} (${kb(own[0].bytes)}), all ${kb(total)}`);
      }
      break;
    }
    case 'delete-list': {
      if (!id) usage();
      if (
        !(await confirm(
          `Delete list ${id} with all its events? Devices that still have it write it back at the next sync; deleting it for good is done in Tab-Bat.`,
        ))
      )
        break;
      const done = deleteList(store, id);
      store.compact();
      console.log(`Deleted: list ${id}, ${done.events} events.`);
      break;
    }
    case 'delete-device': {
      if (!id) usage();
      if (!(await confirm(`Delete the note and backups of device ${id}?`))) break;
      const done = deleteDevice(store, id);
      store.compact();
      console.log(`Deleted: device ${id}, ${done.backups} backup files.`);
      break;
    }
    case 'backup': {
      if (!id) usage();
      // A copy never replaces a file: an older backup stays as it is.
      if (existsSync(id)) {
        console.error(`${id} exists already. Name a new file.`);
        process.exitCode = 1;
        break;
      }
      store.backup(id);
      console.log(`Backed up: ${file} to ${id} (${kb(statSync(id).size)}).`);
      break;
    }
    case 'compact': {
      store.compact();
      console.log(`Compacted: ${file}, ${kb(store.size())} in use.`);
      break;
    }
    default:
      usage();
  }
} finally {
  store.close();
}
