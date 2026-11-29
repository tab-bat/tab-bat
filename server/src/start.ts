/**
 * Starting and stopping the server with checked settings; `main.ts` is the process around it
 * (the environment, signals, the exit). Here, so that both run in the tests.
 */
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import type { ServerEnv } from './env.ts';
import { createTabBatServer, RELEASE, VERSION, type TabBatServer } from './server.ts';
import { Store, StoreError } from './store.ts';

export interface Started {
  server: TabBatServer;
  /** Ends the connections, closes the store, then exits with 0. */
  stop: () => Promise<void>;
}

/**
 * Opens the store and listens. What makes it impossible (a broken data file, a port in use)
 * is said in one line and ends with `exit(1)`: a process without its port would run on,
 * unseen, and a supervisor (`restart: unless-stopped`) would never start it again.
 */
export function startServer(
  settings: ServerEnv,
  exit: (code: number) => void,
): Started | undefined {
  const { token, port, host, file, maxDataBytes, maxFileBytes, maxBodyBytes } = settings;
  mkdirSync(dirname(file), { recursive: true });
  let store: Store;
  try {
    store = new Store(file);
  } catch (error) {
    if (!(error instanceof StoreError)) throw error;
    console.error(error.message);
    exit(1);
    return undefined;
  }
  const server = createTabBatServer(store, token, {
    maxFileBytes,
    maxBodyBytes,
    ...(maxDataBytes === undefined ? {} : { maxDataBytes }),
  });
  server.on('error', (error: NodeJS.ErrnoException) => {
    // Once listening, an error of the socket (too many open files) is written down only.
    if (server.listening) return void console.error('Server:', error.message);
    console.error(
      error.code === 'EADDRINUSE'
        ? `Port ${port} is in use: another server, or a second start of this one.`
        : `Cannot listen on ${host} port ${port}: ${error.message}`,
    );
    // Its timers stopped, so that nothing keeps running where `exit` does not end the process.
    void server.shutdown(0);
    store.close();
    exit(1);
  });
  server.listen(port, host, () => {
    const address = server.address();
    const at = address && typeof address === 'object' ? address.port : port;
    console.log(
      `Tab-Bat server ${RELEASE} (protocol ${VERSION}) on ${host} port ${at}, data in ${file}`,
    );
  });
  const stop = async () => {
    await server.shutdown();
    store.close();
    exit(0);
  };
  return { server, stop };
}
