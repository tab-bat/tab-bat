/**
 * Values someone else may put where Tab-Bat expects its own data: in a file, a storage
 * location, an event of another device, a message to the server. Every guard is run against
 * all of them (`src/lib/guards.test.ts`, `server/test/routes.test.ts`): it never throws, never
 * hangs, and takes none of them where they do not fit.
 *
 * Built from the bounds in `src/lib/limits.ts`, so that "one over the limit" follows the limit.
 * Imported with its extension: the server's tests (plain Node) read it too.
 */
import {
  MAX_DEPTH,
  MAX_NODE_ID_LENGTH,
  MAX_PACK_NUMBER,
  MAX_STAMP,
  MAX_TEXT_LENGTH,
} from '../limits.ts';

/**
 * What a field holds. A hostile value names the kinds it is a fair value of (a note may be
 * called `constructor`; a list id may not), and a guard must refuse it everywhere else.
 *
 * - `text`: free text of the user (a title, a name, a note), at most `MAX_TEXT_LENGTH`.
 * - `id`: a list or device id: a safe name, never one every object inherits or one reserved here.
 * - `nodeId`: an entry's id: any text up to `MAX_NODE_ID_LENGTH`, looked up only in maps.
 * - `hlc`: an event's time stamp, `wwwwwwwwwwwww:cccc:device`.
 * - `stamp`: a time in milliseconds, a whole number from 0 to `MAX_STAMP`.
 * - `time`: a time as the browser gives it, also with a fraction, from 0 to `MAX_STAMP`.
 * - `count`: a pack number or a count, a whole number from 0 to `MAX_PACK_NUMBER`.
 * - `no-limit`: -1, where a number may also say that there is no limit.
 * - `order`: a place among others, also with a fraction or below 0, within `MAX_QUEUE_ORDER`.
 * - `flag`: true or false.
 * - `null`: the field may be null.
 * - `list`: an array (checked further by the guard).
 * - `record`: an object whose fields are not known here (a newer version's), kept as it is.
 * - `data`: packed or sealed data: any text (its size is bounded where it is read).
 * - `missing`: the field may be left out.
 */
export type FieldKind =
  | 'text'
  | 'id'
  | 'nodeId'
  | 'hlc'
  | 'stamp'
  | 'time'
  | 'count'
  | 'no-limit'
  | 'order'
  | 'flag'
  | 'null'
  | 'list'
  | 'record'
  | 'data'
  | 'missing';

export interface Hostile {
  name: string;
  value: unknown;
  /** The kinds of field this value is fair in; everywhere else it must be refused. */
  fair: readonly FieldKind[];
  /** Not expressible as JSON (cycles of objects, `undefined`): only for guards of values. */
  notJson?: boolean;
}

/** An array `depth` levels deep, built without recursion. */
export function nested(depth: number): unknown[] {
  let value: unknown[] = [];
  for (let i = 0; i < depth; i++) value = [value];
  return value;
}

/** An object that contains itself. */
function cycle(): Record<string, unknown> {
  const value: Record<string, unknown> = { id: 'a' };
  value.self = value;
  return value;
}

/** Nodes of a tree whose children name each other in a ring (cycles by id). */
export function cycleByIdNodes(): unknown[] {
  return [
    { id: 'root', type: 'root', children: ['w'] },
    { id: 'w', type: 'window', children: ['a'] },
    { id: 'a', type: 'tab', url: 'https://a.example/', children: ['b'] },
    { id: 'b', type: 'tab', url: 'https://b.example/', children: ['a'] },
  ];
}

/** Nodes of a tree with one chain of tabs `depth` deep below a window. */
export function deepChainNodes(depth: number): unknown[] {
  const nodes: Record<string, unknown>[] = [
    { id: 'root', type: 'root', children: ['w'] },
    { id: 'w', type: 'window', children: ['t0'] },
  ];
  for (let i = 0; i < depth; i++) {
    nodes.push({
      id: `t${i}`,
      type: 'tab',
      url: `https://example.com/${i}`,
      children: i + 1 < depth ? [`t${i + 1}`] : [],
    });
  }
  return nodes;
}

const TEXTUAL: readonly FieldKind[] = ['text', 'nodeId'];
const longText = 'x'.repeat(MAX_TEXT_LENGTH + 1);
const tenMegabytes = 'y'.repeat(10 * 1024 * 1024);

export const HOSTILE: readonly Hostile[] = [
  // Names every object inherits.
  { name: '__proto__', value: '__proto__', fair: TEXTUAL },
  { name: 'constructor', value: 'constructor', fair: TEXTUAL },
  { name: 'hasOwnProperty', value: 'hasOwnProperty', fair: TEXTUAL },
  { name: 'toString', value: 'toString', fair: TEXTUAL },
  // Ids that mean something here.
  { name: 'reserved id private', value: 'private', fair: TEXTUAL },
  { name: 'reserved id root', value: 'root', fair: TEXTUAL },
  // Path characters.
  { name: 'parent folder', value: '..', fair: TEXTUAL },
  { name: 'this folder', value: '.', fair: TEXTUAL },
  { name: 'path up', value: '../x', fair: TEXTUAL },
  { name: 'slash', value: 'a/b', fair: TEXTUAL },
  { name: 'backslash', value: 'a\\b', fair: TEXTUAL },
  { name: 'nul', value: 'a\u0000b', fair: TEXTUAL },
  { name: 'encoded dots', value: '%2e%2e%2f', fair: TEXTUAL },
  { name: 'empty text', value: '', fair: ['text'] },
  { name: 'id one too long', value: 'a'.repeat(65), fair: TEXTUAL },
  { name: 'node id too long', value: 'n'.repeat(MAX_NODE_ID_LENGTH + 1), fair: ['text'] },
  { name: 'text one too long', value: longText, fair: [] },
  { name: 'ten megabytes', value: tenMegabytes, fair: [] },
  // Numbers.
  { name: '2^53', value: 2 ** 53, fair: [] },
  { name: 'beyond 2^53', value: 2 ** 53 + 2, fair: [] },
  { name: '1e300', value: 1e300, fair: [] },
  { name: 'NaN', value: NaN, fair: [] },
  { name: 'Infinity', value: Infinity, fair: [] },
  { name: '-Infinity', value: -Infinity, fair: [] },
  { name: 'negative', value: -1, fair: ['order', 'no-limit'] },
  { name: 'fraction', value: 1.5, fair: ['time', 'order'] },
  { name: 'pack number one too high', value: MAX_PACK_NUMBER + 1, fair: ['stamp', 'time'] },
  { name: 'stamp one too far ahead', value: MAX_STAMP + 1, fair: [] },
  { name: 'number as text', value: '5', fair: [...TEXTUAL, 'id'] },
  // Time stamps of events: in the far future (held, not refused), and broken.
  {
    name: 'event stamp far ahead',
    value: '9999999999999:0000:dev',
    fair: ['hlc', 'text', 'nodeId'],
  },
  {
    name: 'event stamp with a long device',
    value: `0000000000001:0000:${'d'.repeat(10_000)}`,
    fair: TEXTUAL,
  },
  { name: 'event stamp with a path', value: '0000000000001:0000:../x', fair: TEXTUAL },
  // Shapes.
  { name: 'null', value: null, fair: ['null'] },
  { name: 'true', value: true, fair: ['flag'] },
  { name: 'empty array', value: [], fair: ['list'] },
  { name: 'array of an object', value: [{}], fair: ['list'] },
  { name: 'array instead of a record', value: [['a', 1]], fair: ['list'] },
  { name: 'empty record', value: {}, fair: ['record'] },
  {
    name: 'record with an inherited name',
    value: JSON.parse('{"__proto__": {"x": 1}, "constructor": 1}'),
    fair: [],
  },
  // `JSON.stringify` gives up at some thousand levels: see `DEEP_JSON` for text.
  { name: 'nesting 10,000 deep', value: nested(MAX_DEPTH * 50), fair: ['list'], notJson: true },
  { name: 'nodes in a ring', value: cycleByIdNodes(), fair: ['list'] },
  { name: 'object that contains itself', value: cycle(), fair: ['record'], notJson: true },
  { name: 'undefined', value: undefined, fair: ['missing'], notJson: true },
];

/** JSON nested 10,000 deep, as text: `JSON.parse` reads it, `JSON.stringify` could not write it. */
export const DEEP_JSON = `${'['.repeat(MAX_DEPTH * 50)}${']'.repeat(MAX_DEPTH * 50)}`;

/** Whether a hostile value is fair in a field of these kinds (any text is fair as `data`). */
export function fairIn(hostile: Hostile, kinds: readonly FieldKind[]): boolean {
  if (kinds.includes('data') && typeof hostile.value === 'string') return true;
  return hostile.fair.some((kind) => kinds.includes(kind));
}

/** A copy of `sample` with `value` at `path` (`a.b` for a field inside a field). */
export function withValue(sample: unknown, path: string, value: unknown): unknown {
  const copy = structuredClone(sample) as Record<string, unknown>;
  const parts = path.split('.');
  let at = copy;
  for (const part of parts.slice(0, -1)) {
    at = (Object.hasOwn(at, part) ? at[part] : undefined) as Record<string, unknown>;
  }
  // Defined, not assigned: also a name every object inherits becomes a field of its own.
  Object.defineProperty(at, parts.at(-1)!, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  });
  return copy;
}
