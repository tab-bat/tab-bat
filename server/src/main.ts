/**
 * Starts the Tab-Bat server. Settings from the environment:
 *
 *   TAB_BAT_TOKEN   the access token the installations enter (required, at least 16 characters,
 *                   not just a few different ones)
 *   PORT            where it listens (default 8787)
 *   HOST            the address it listens on (default 127.0.0.1; the Docker image: 0.0.0.0)
 *   DATA            the SQLite file (default ./data/tab-bat.sqlite)
 *   MAX_DATA_MB     optional: above this size of the data in use, writing is refused (507)
 *   MAX_FILE_MB     one file or event at most (default 4)
 *   MAX_BODY_MB     one request at most, and about one page of events (default 8)
 *
 * A value that does not fit stops the server with a message (`env.ts`).
 */
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { readEnv } from './env.ts';
import { createTabBatServer, RELEASE, VERSION } from './server.ts';
import { Store, StoreError } from './store.ts';

const settings = readEnv(process.env);
if (!settings.ok) {
  for (const error of settings.errors) console.error(error);
  process.exit(1);
}
const { token, port, host, file, maxDataBytes, maxFileBytes, maxBodyBytes } = settings.env;
mkdirSync(dirname(file), { recursive: true });

let store: Store;
try {
  store = new Store(file);
} catch (error) {
  if (!(error instanceof StoreError)) throw error;
  console.error(error.message);
  process.exit(1);
}
const server = createTabBatServer(store, token, {
  maxFileBytes,
  maxBodyBytes,
  ...(maxDataBytes === undefined ? {} : { maxDataBytes }),
});
// Not listening is the end: a process without its port would run on, unseen, and a
// supervisor (`restart: unless-stopped`) would never start it again.
server.on('error', (error: NodeJS.ErrnoException) => {
  // Once listening, an error of the socket (too many open files) is written down only.
  if (server.listening) return void console.error('Server:', error.message);
  console.error(
    error.code === 'EADDRINUSE'
      ? `Port ${port} is in use: another server, or a second start of this one.`
      : `Cannot listen on port ${port}: ${error.message}`,
  );
  store.close();
  process.exit(1);
});
server.listen(port, host, () => {
  const address = server.address();
  const at = address && typeof address === 'object' ? address.port : port;
  console.log(
    `Tab-Bat server ${RELEASE} (protocol ${VERSION}) on ${host} port ${at}, data in ${file}`,
  );
});

// A safety net: what was not caught is written down, the server goes on. Requests and
// sockets catch their own errors; ending here would let one bad request stop the server.
process.on('uncaughtException', (error) => console.error('Unexpected error:', error));
process.on('unhandledRejection', (error) => console.error('Unexpected error:', error));

const stop = () => {
  void server.shutdown().then(() => {
    store.close();
    process.exit(0);
  });
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
