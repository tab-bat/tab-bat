/**
 * The server's settings from the environment, checked. A value that does not fit stops the
 * server with a message: silently ignoring `MAX_DATA_MB=500MB` (no limit at all) or listening
 * on `PORT=abc` (`NaN`) would hide the mistake until it hurts.
 */

export interface ServerEnv {
  token: string;
  port: number;
  file: string;
  /** Above this size of the data, writing is refused; none if not set. */
  maxDataBytes?: number;
}

/** The settings, or what is wrong with them (one message per mistake). */
export function readEnv(
  env: Record<string, string | undefined>,
): { ok: true; env: ServerEnv } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  const token = env.TAB_BAT_TOKEN ?? '';
  if (token.length < 16) {
    errors.push('TAB_BAT_TOKEN is missing or shorter than 16 characters.');
  } else if (new Set(token).size < 8) {
    // "aaaaaaaaaaaaaaaa" is long enough, but guessed at once.
    errors.push(
      'TAB_BAT_TOKEN is too simple. Generate a random one, e.g. with `openssl rand -base64 32`.',
    );
  }
  const portText = env.PORT?.trim() || '8787';
  const port = /^\d+$/.test(portText) ? Number(portText) : NaN;
  if (!Number.isInteger(port) || port > 65535) {
    errors.push(`PORT must be a number from 0 to 65535, not "${env.PORT}".`);
  }
  const maxText = env.MAX_DATA_MB?.trim() ?? '';
  let maxDataBytes: number | undefined;
  if (maxText !== '') {
    const mb = /^\d+(\.\d+)?$/.test(maxText) ? Number(maxText) : NaN;
    if (!Number.isFinite(mb)) {
      errors.push(
        `MAX_DATA_MB must be a number of megabytes (like 500), not "${env.MAX_DATA_MB}".`,
      );
    } else if (mb > 0) {
      maxDataBytes = mb * 1024 * 1024;
    }
  }
  if (errors.length > 0) return { ok: false, errors };
  return {
    ok: true,
    env: {
      token,
      port,
      file: env.DATA || './data/tab-bat.sqlite',
      ...(maxDataBytes === undefined ? {} : { maxDataBytes }),
    },
  };
}
