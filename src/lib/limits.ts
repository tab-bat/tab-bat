/**
 * Every bound on data from outside (files, storage locations, the server, other devices,
 * drops, pastes), in one place. A guard or reader that needs a bound imports it from here;
 * the hostile values of the tests (`src/lib/test/hostile.ts`) are built from the same numbers,
 * so that "one over the limit" is tried at every boundary.
 *
 * The numbers are generous: far above anything Tab-Bat itself writes, low enough that one
 * made-up file or event cannot freeze a page, overflow the stack or fill the memory.
 * The server (`server/src/server.ts`) has its own limits, as it is a package of its own.
 */

const KIB = 1024;
const MIB = 1024 * KIB;
const DAY_MS = 24 * 60 * 60 * 1000;

// --- Sizes ---------------------------------------------------------------------------------

/** Nodes in one backup, file to import, sealed list or paste (more would freeze the background). */
export const MAX_BACKUP_NODES = 200_000;

/**
 * Levels below the root of a tree from outside. Deeper entries are lifted to this level
 * (never dropped), so that walking the tree cannot overflow the stack.
 */
export const MAX_DEPTH = 200;

/**
 * Characters of one text of an entry: a title, an address, a note, a name. The browsers take
 * addresses of up to 2 MiB; longer texts are cut when a file is read, and left out when an
 * event brings them.
 */
export const MAX_TEXT_LENGTH = 2 * MIB;

/**
 * Levels of a value in a field of an event (a window's bounds has one). A value nested some
 * thousand levels deep is read by `JSON.parse` but cannot be written again by
 * `JSON.stringify`: taken in, it would stop every later save of the list.
 */
export const MAX_VALUE_DEPTH = 32;

/** Characters of a node id from outside (Tab-Bat makes UUIDs and short paths). */
export const MAX_NODE_ID_LENGTH = 4 * KIB;

/** Bytes of a file picked for import or for settings: read whole, so refused above this. */
export const MAX_FILE_BYTES = 256 * MIB;

/**
 * Bytes of one file downloaded from a storage location or the server, and of one folder
 * listing of a WebDAV server. An entry of a listing takes about 350 to 900 bytes, depending on
 * the server: at least 70,000 files in one folder. The fullest folder is that of one device's
 * packs in a list, which grows until every device has read them; above the bound the list
 * can no longer be read or tidied up there, so it is not set lower for listings.
 */
export const MAX_DOWNLOAD_BYTES = 64 * MIB;

/**
 * Characters of one pack as this device writes it (sealed). A pack is the same file in every
 * place, so this is below what any of them takes for one file (the Tab-Bat server: 4 MiB per
 * file and event); more events go into several packs with numbers in a row.
 */
export const MAX_PACK_CHARS = 1 * MIB;

/**
 * Characters of the packs sent to the server in one request (it takes 8 MiB by default); a
 * single larger pack goes alone. A server that takes less answers 413: then halved.
 */
export const MAX_POST_CHARS = 4 * MIB;

/**
 * Bytes of one file on a Tab-Bat server that does not say what it takes (older servers):
 * the default of every server (`MAX_FILE_MB`).
 */
export const SERVER_FILE_BYTES = 4 * MIB;

/**
 * Characters of one part of a snapshot or a backup too large for a place (`sync/split.ts`):
 * as a pack, below what any place takes for one file.
 */
export const MAX_PART_CHARS = 1 * MIB;

/** Parts of one file at most, and characters of the whole they make: read whole. */
export const MAX_PARTS = 256;
export const MAX_JOINED_CHARS = 256 * MIB;

/** Bytes a backup or device file may unpack to: a few kilobytes can unpack to gigabytes. */
export const MAX_UNPACKED_BYTES = 512 * MIB;

/** Bytes a share code or setup code may unpack to (codes are small). */
export const MAX_CODE_BYTES = 20 * MIB;

/** Characters of the HTML of a drop that are read for the links' titles. */
export const MAX_DROP_HTML_LENGTH = 1 * MIB;

// --- Numbers --------------------------------------------------------------------------------

/**
 * The highest pack number (per device and list). `2^53 + 1` is `2^53`: a pack numbered near
 * it would make every later pack of that device take the same number.
 */
export const MAX_PACK_NUMBER = 2 ** 31;

/**
 * The latest time stamp from outside, in milliseconds: the largest with 13 digits (the time
 * part of an event's stamp), in the year 2286. Beyond it is no time Tab-Bat wrote.
 */
export const MAX_STAMP = 9_999_999_999_999;

/** Rounds of PBKDF2 for a passphrase from a file: not so few that it is easy to guess. */
export const MIN_PASSPHRASE_ROUNDS = 100_000;
/** Not so many that opening the file hangs. */
export const MAX_PASSPHRASE_ROUNDS = 10_000_000;

// --- Time -----------------------------------------------------------------------------------

/**
 * How far a time from elsewhere may be ahead of this device's clock. A time further ahead
 * does not move the clock (else one stamp from the far future would make every later change
 * here lose against it, or push the clock past what a stamp can hold), and its event waits
 * until its time comes.
 */
export const MAX_AHEAD_MS = DAY_MS;

/**
 * A time from elsewhere that decides something here (a list's description, a removed
 * device's mark): one further ahead than `MAX_AHEAD_MS` counts as `now`, so that a made-up
 * stamp cannot win every later decision. Within the bound it is taken as it is (clocks
 * differ a little).
 */
export const notFarAhead = (stamp: number, now: number): number =>
  stamp > now + MAX_AHEAD_MS ? now : stamp;

/** Events held because their time is too far ahead, at most, per list. */
export const MAX_HELD_AHEAD = 1000;

/** The largest number, also below zero, that places a tab in the queue of its window (`queueOrder`). */
export const MAX_QUEUE_ORDER = 1_000_000_000;

/** How old a request to join may be before it is no longer answered. */
export const JOIN_MAX_AGE_MS = 30 * 60 * 1000;

/** How far a request to join may be ahead of this clock (a little: clocks differ). */
export const JOIN_AHEAD_MS = 60 * 1000;

/**
 * How much one read of a list's events on the server takes at most: packs, and characters of
 * their data. A longer log is read on in the next round, from where this one ended.
 */
export const MAX_READ_PACKS = 20_000;
export const MAX_READ_CHARS = 64 * MIB;

/** The longest name of a device or a browser in a request to join; longer ones are cut when written. */
export const MAX_JOIN_NAME_LENGTH = 200;

/** The longest name of the device a synced setting came from; longer ones are cut when read. */
export const MAX_DEVICE_NAME_LENGTH = 200;

/** The longest name of this profile (the window's title, the strip); longer ones are cut. */
export const MAX_PROFILE_NAME_LENGTH = 40;

/** How long one request to a storage location or the server may take. */
export const REQUEST_TIMEOUT_MS = 30_000;

/** How many daily backups of a device a storage location keeps (the oldest beyond go). */
export const BACKUPS_KEPT = 14;

/**
 * The list of a storage location's daily backups reads at most this many devices' folders,
 * and shows at most this many backups of each (the newest): someone who can write there
 * could otherwise make it read thousands of folders. Each device keeps `BACKUPS_KEPT`.
 */
export const MAX_BACKUP_DEVICES = 100;
export const MAX_BACKUPS_LISTED = 60;
