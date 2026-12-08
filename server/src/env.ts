/**
 * The server's settings from the environment, checked. A value that does not fit stops the
 * server with a message: silently ignoring `MAX_DATA_MB=500MB` (no limit at all) or listening
 * on `PORT=abc` (`NaN`) would hide the mistake until it hurts.
 */

export interface ServerEnv {
  token: string;
  port: number;
  /** The address it listens on: this computer only, unless set (the Docker image: all). */
  host: string;
  file: string;
  /** Above this size of the data, writing is refused; none if not set, or set to 0. */
  maxDataBytes?: number;
  /** One file (snapshot, backup, description) and one event at most (MAX_FILE_MB). */
  maxFileBytes: number;
  /** One request body at most, and about one page of events (MAX_BODY_MB). */
  maxBodyBytes: number;
  /** Hours between the automatic backups of the database; 0: none (BACKUP_EVERY_HOURS). */
  backupEveryHours: number;
  /** How many automatic backups are kept (BACKUP_KEEP). */
  backupKeep: number;
}

/** The defaults of the size limits, in MB. */
export const DEFAULT_FILE_MB = 4;
export const DEFAULT_BODY_MB = 8;
/**
 * The highest limit for a file or a body: a page of events is one JSON text of about the body
 * limit, and V8's strings end at about 512 MB.
 */
const MAX_LIMIT_MB = 256;
/** The defaults of the automatic backups: one a day, the last week's kept. */
export const DEFAULT_BACKUP_EVERY_HOURS = 24;
export const DEFAULT_BACKUP_KEEP = 7;
/** At most a year between backups, at most a thousand kept. */
const MAX_BACKUP_EVERY_HOURS = 8760;
const MAX_BACKUP_KEEP = 1000;
const MB = 1024 * 1024;

/** A number of megabytes from a setting: the number, undefined if empty, NaN if no number. */
function megabytes(text: string | undefined): number | undefined {
  const trimmed = text?.trim() ?? '';
  if (trimmed === '') return undefined;
  return /^\d+(\.\d+)?$/.test(trimmed) ? Number(trimmed) : NaN;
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
  const dataMb = megabytes(env.MAX_DATA_MB);
  let maxDataBytes: number | undefined;
  if (dataMb !== undefined && !Number.isFinite(dataMb)) {
    errors.push(`MAX_DATA_MB must be a number of megabytes (like 500), not "${env.MAX_DATA_MB}".`);
  } else if (dataMb !== undefined && dataMb > 0) {
    // 0 is "no limit", like leaving it empty (README): a limit of nothing would refuse every
    // write, which nobody sets on purpose.
    maxDataBytes = dataMb * MB;
  }
  let limitsFit = true;
  const limit = (name: 'MAX_FILE_MB' | 'MAX_BODY_MB', fallback: number): number => {
    const mb = megabytes(env[name]) ?? fallback;
    if (!(mb >= 1 && mb <= MAX_LIMIT_MB)) {
      limitsFit = false;
      errors.push(
        `${name} must be a number of megabytes from 1 to ${MAX_LIMIT_MB}, not "${env[name]}".`,
      );
    }
    return Math.floor(mb * MB);
  };
  const maxFileBytes = limit('MAX_FILE_MB', DEFAULT_FILE_MB);
  const maxBodyBytes = limit('MAX_BODY_MB', DEFAULT_BODY_MB);
  // A request carries one event at least, and an event may be as large as a file.
  if (limitsFit && maxBodyBytes < maxFileBytes) {
    errors.push('MAX_BODY_MB must not be smaller than MAX_FILE_MB.');
  }
  const whole = (
    name: 'BACKUP_EVERY_HOURS' | 'BACKUP_KEEP',
    fallback: number,
    min: number,
    max: number,
    what: string,
  ) => {
    const text = env[name]?.trim() ?? '';
    const value = text === '' ? fallback : /^\d+$/.test(text) ? Number(text) : NaN;
    if (!(value >= min && value <= max)) {
      errors.push(
        `${name} must be a whole number from ${min} to ${max}${what}, not "${env[name]}".`,
      );
    }
    return value;
  };
  const backupEveryHours = whole(
    'BACKUP_EVERY_HOURS',
    DEFAULT_BACKUP_EVERY_HOURS,
    0,
    MAX_BACKUP_EVERY_HOURS,
    ' (hours; 0: no automatic backups)',
  );
  const backupKeep = whole('BACKUP_KEEP', DEFAULT_BACKUP_KEEP, 1, MAX_BACKUP_KEEP, '');
  if (errors.length > 0) return { ok: false, errors };
  return {
    ok: true,
    env: {
      token,
      port,
      host: env.HOST?.trim() || '127.0.0.1',
      file: env.DATA || './data/tab-bat.sqlite',
      maxFileBytes,
      maxBodyBytes,
      backupEveryHours,
      backupKeep,
      ...(maxDataBytes === undefined ? {} : { maxDataBytes }),
    },
  };
}
