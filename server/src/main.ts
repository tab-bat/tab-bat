/**
 * Starts the Tab-Bat server. Settings from the environment:
 *
 *   TAB_BAT_TOKEN   the access token the installations enter (required, at least 16 characters,
 *                   not just a few different ones)
 *   PORT            where it listens (default 8787)
 *   DATA            the SQLite file (default ./data/tab-bat.sqlite)
 *   MAX_DATA_MB     optional: above this size of the file, writing is refused (507)
 */
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { createTabBatServer, VERSION } from './server.ts';
import { Store, StoreError } from './store.ts';

const token = process.env.TAB_BAT_TOKEN ?? '';
if (token.length < 16) {
  console.error('TAB_BAT_TOKEN is missing or shorter than 16 characters.');
  process.exit(1);
}
// "aaaaaaaaaaaaaaaa" is long enough, but guessed at once.
if (new Set(token).size < 8) {
  console.error(
    'TAB_BAT_TOKEN is too simple. Generate a random one, e.g. with `openssl rand -base64 32`.',
  );
  process.exit(1);
}
const port = Number(process.env.PORT ?? 8787);
const file = process.env.DATA ?? './data/tab-bat.sqlite';
const maxMb = Number(process.env.MAX_DATA_MB ?? 0);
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
  ...(maxMb > 0 ? { maxDataBytes: maxMb * 1024 * 1024 } : {}),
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
