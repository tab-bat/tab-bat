/**
 * Starts the Tab-Bat server. Settings from the environment:
 *
 *   TAB_BAT_TOKEN   the access token the installations enter (required, at least 16 characters,
 *                   not just a few different ones)
 *   PORT            where it listens (default 8787)
 *   DATA            the SQLite file (default ./data/tab-bat.sqlite)
 *   MAX_DATA_MB     optional: above this size of the data in use, writing is refused (507)
 *
 * A value that does not fit stops the server with a message (`env.ts`).
 */
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { readEnv } from './env.ts';
import { createTabBatServer, VERSION } from './server.ts';
import { Store, StoreError } from './store.ts';

const settings = readEnv(process.env);
if (!settings.ok) {
  for (const error of settings.errors) console.error(error);
  process.exit(1);
}
const { token, port, file, maxDataBytes } = settings.env;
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
  ...(maxDataBytes === undefined ? {} : { maxDataBytes }),
});
server.listen(port, () =>
  console.log(`Tab-Bat server ${VERSION} on port ${port}, data in ${file}`),
);

// A safety net: what was not caught is written down, the server goes on.
process.on('uncaughtException', (error) => console.error('Unexpected error:', error));
process.on('unhandledRejection', (error) => console.error('Unexpected error:', error));

const stop = () => {
  server.close(() => {
    store.close();
    process.exit(0);
  });
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
