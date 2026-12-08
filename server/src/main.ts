/**
 * Starts the Tab-Bat server. Settings from the environment:
 *
 *   TAB_BAT_TOKEN   the access token the installations enter (required, at least 16 characters,
 *                   not just a few different ones)
 *   PORT            where it listens (default 8787)
 *   HOST            the address it listens on (default 127.0.0.1; the Docker image: 0.0.0.0)
 *   DATA            the SQLite file (default ./data/tab-bat.sqlite)
 *   MAX_DATA_MB     optional: above this size of the data in use, writing is refused (507);
 *                   empty or 0: no limit
 *   MAX_FILE_MB     one file or event at most (default 4)
 *   MAX_BODY_MB     one request at most, and about one page of events (default 8)
 *   BACKUP_EVERY_HOURS  hours between the automatic backups into `backups/` next to DATA
 *                   (default 24; 0: none)
 *   BACKUP_KEEP     how many automatic backups are kept (default 7)
 *
 * A value that does not fit stops the server with a message (`env.ts`); starting and stopping
 * are in `start.ts`.
 */
import { readEnv } from './env.ts';
import { startServer } from './start.ts';

const settings = readEnv(process.env);
if (!settings.ok) {
  for (const error of settings.errors) console.error(error);
  process.exit(1);
}
const started = startServer(settings.env, (code) => process.exit(code));

// A safety net: what was not caught is written down, the server goes on. Requests and
// sockets catch their own errors; ending here would let one bad request stop the server.
process.on('uncaughtException', (error) => console.error('Unexpected error:', error));
process.on('unhandledRejection', (error) => console.error('Unexpected error:', error));

if (started) {
  process.on('SIGINT', () => void started.stop());
  process.on('SIGTERM', () => void started.stop());
}
