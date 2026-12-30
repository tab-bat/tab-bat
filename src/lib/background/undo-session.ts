/**
 * The last undo and redo steps in the session's memory (`storage.session`), so that they
 * outlast the background going to sleep (Chrome stops it after 30 seconds of quiet). Like
 * the private windows there, they are gone with the browser, and with an update or reload
 * of Tab-Bat.
 *
 * What goes there: only steps that touch no entry of a list kept private (`keptPrivate`:
 * the private windows and every private list), before or after them, and whose label names
 * none (`labelLists`: a copy out of a private window names the entry it copied). A step
 * that does stops the steps older than it, too, so that undo after a restart takes back the
 * same steps in the same order, only fewer. The steps go newest first, up to `MAX_UNDO_SESSION_BYTES`.
 *
 * What comes back is checked (rule 4): a step that does not fit leaves out it and every
 * older one, and so does a step that names a list not usable here now (gone, not loaded, or
 * private since), so that undo never brings entries back into another list.
 */
import { isNodeId, isRecord, isStamp, isText } from '../guards';
import { MAX_BACKUP_NODES } from '../limits';
import { FIELDS } from '../tree/field-checks';
import { isListId, type ListId, type NodeId, type TreeNode } from '../tree/types';
import type { UndoStep } from './commit';

/** The key in the session's memory. */
export const UNDO_SESSION_KEY = 'undoSteps';

/**
 * At most this much of the session's memory (10 MiB in Chrome, shared with the private
 * windows): a step that deletes thousands of entries holds them twice.
 */
export const MAX_UNDO_SESSION_BYTES = 2 * 1024 * 1024;

/** One step as stored: its maps as lists of pairs. */
interface StoredStep {
  id: string;
  label: string;
  at: number;
  reopen?: string[];
  close?: string[];
  moveBack?: string[];
  opened?: string[];
  front?: string;
  back?: string;
  labelLists?: ListId[];
  restored?: ListId[];
  previous: [NodeId, TreeNode | null][];
  lists: [NodeId, ListId][];
  listsAfter: [NodeId, ListId][];
  nodesAfter: [NodeId, TreeNode | null][];
}

/** The steps as stored, oldest first, as `Commit` keeps them. */
export interface StoredUndo {
  v: 1;
  undo: StoredStep[];
  redo: StoredStep[];
}

/** Whether a step touches an entry of a list for which `isPrivate` holds, before or after. */
function touchesPrivate(step: UndoStep, isPrivate: (listId: ListId) => boolean): boolean {
  return [...step.lists.values(), ...step.listsAfter.values(), ...(step.restored ?? [])].some(
    isPrivate,
  );
}

/** Whether a step's label names an entry of a list for which `isPrivate` holds. */
function namesPrivate(step: UndoStep, isPrivate: (listId: ListId) => boolean): boolean {
  return (step.labelLists ?? []).some(isPrivate);
}

function toStored(step: UndoStep): StoredStep {
  return {
    id: step.id,
    label: step.label,
    at: step.at,
    ...(step.reopen ? { reopen: step.reopen } : {}),
    ...(step.close ? { close: step.close } : {}),
    ...(step.moveBack ? { moveBack: step.moveBack } : {}),
    ...(step.opened ? { opened: step.opened } : {}),
    ...(step.front ? { front: step.front } : {}),
    ...(step.back ? { back: step.back } : {}),
    ...(step.labelLists ? { labelLists: step.labelLists } : {}),
    ...(step.restored ? { restored: step.restored } : {}),
    previous: [...step.previous],
    lists: [...step.lists],
    listsAfter: [...step.listsAfter],
    nodesAfter: [...step.nodesAfter],
  };
}

const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;

/**
 * The newest steps of one stack that may be stored (see above), oldest first, and the bytes
 * left of `budget`.
 */
function storable(
  steps: readonly UndoStep[],
  isPrivate: (listId: ListId) => boolean,
  budget: number,
): { kept: StoredStep[]; left: number } {
  const kept: StoredStep[] = [];
  let left = budget;
  for (let i = steps.length - 1; i >= 0; i--) {
    const step = steps[i]!;
    // A step that crossed between private and normal touched a private list by its nature.
    if (step.crossing || touchesPrivate(step, isPrivate)) break;
    // Its label names an entry of a private list: the name stays in memory only.
    if (namesPrivate(step, isPrivate)) break;
    const stored = toStored(step);
    const size = bytes(stored);
    if (size > left) break;
    left -= size;
    kept.unshift(stored);
  }
  return { kept, left };
}

/** What of the steps goes into the session's memory (see above). */
export function undoForSession(
  undo: readonly UndoStep[],
  redo: readonly UndoStep[],
  isPrivate: (listId: ListId) => boolean,
  maxBytes = MAX_UNDO_SESSION_BYTES,
): StoredUndo {
  const forUndo = storable(undo, isPrivate, maxBytes);
  const forRedo = storable(redo, isPrivate, forUndo.left);
  return { v: 1, undo: forUndo.kept, redo: forRedo.kept };
}

const KINDS = new Set<string>(['root', ...Object.keys(FIELDS)]);

/** A node as this code writes it, shallow: id, kind, place. */
function isNode(value: unknown, id: NodeId): value is TreeNode {
  return (
    isRecord(value) &&
    value.id === id &&
    typeof value.type === 'string' &&
    KINDS.has(value.type) &&
    (value.parentId === null || isNodeId(value.parentId)) &&
    Array.isArray(value.children) &&
    value.children.length <= MAX_BACKUP_NODES &&
    value.children.every(isNodeId)
  );
}

function pairs<T>(
  value: unknown,
  isValue: (v: unknown, id: NodeId) => v is T,
): value is [NodeId, T][] {
  return (
    Array.isArray(value) &&
    value.length <= MAX_BACKUP_NODES &&
    value.every(
      (pair) =>
        Array.isArray(pair) && pair.length === 2 && isNodeId(pair[0]) && isValue(pair[1], pair[0]),
    )
  );
}

const isNodeOrNull = (v: unknown, id: NodeId): v is TreeNode | null => v === null || isNode(v, id);
const isList = (v: unknown): v is ListId => isListId(v);
const isListIds = (v: unknown): v is ListId[] =>
  Array.isArray(v) && v.length <= MAX_BACKUP_NODES && v.every(isListId);
const isIds = (v: unknown): v is string[] =>
  Array.isArray(v) && v.length <= MAX_BACKUP_NODES && v.every(isNodeId);

function isStoredStep(value: unknown): value is StoredStep {
  return (
    isRecord(value) &&
    isNodeId(value.id) &&
    isText(value.label) &&
    isStamp(value.at) &&
    (value.reopen === undefined || isIds(value.reopen)) &&
    (value.close === undefined || isIds(value.close)) &&
    (value.moveBack === undefined || isIds(value.moveBack)) &&
    (value.opened === undefined || isIds(value.opened)) &&
    (value.front === undefined || isNodeId(value.front)) &&
    (value.back === undefined || isNodeId(value.back)) &&
    (value.labelLists === undefined || isListIds(value.labelLists)) &&
    (value.restored === undefined || isListIds(value.restored)) &&
    pairs(value.previous, isNodeOrNull) &&
    pairs(value.lists, isList) &&
    pairs(value.listsAfter, isList) &&
    pairs(value.nodesAfter, isNodeOrNull)
  );
}

/**
 * The newest steps of a stored stack that fit and name only lists `usable` says yes to,
 * oldest first (see above).
 */
function readStack(
  value: unknown,
  usable: (listId: ListId) => boolean,
  maxSteps: number,
): UndoStep[] {
  if (!Array.isArray(value)) return [];
  const steps: UndoStep[] = [];
  for (let i = value.length - 1; i >= 0 && steps.length < maxSteps; i--) {
    const stored: unknown = value[i];
    if (!isStoredStep(stored)) break;
    if (![...stored.lists, ...stored.listsAfter].every(([, listId]) => usable(listId))) break;
    if (!(stored.labelLists ?? []).every(usable)) break;
    steps.unshift({
      id: stored.id,
      label: stored.label,
      at: stored.at,
      ...(stored.reopen ? { reopen: stored.reopen } : {}),
      ...(stored.close ? { close: stored.close } : {}),
      ...(stored.moveBack ? { moveBack: stored.moveBack } : {}),
      ...(stored.opened ? { opened: stored.opened } : {}),
      ...(stored.front ? { front: stored.front } : {}),
      ...(stored.back ? { back: stored.back } : {}),
      ...(stored.labelLists ? { labelLists: stored.labelLists } : {}),
      ...(stored.restored ? { restored: stored.restored } : {}),
      previous: new Map(stored.previous),
      lists: new Map(stored.lists),
      listsAfter: new Map(stored.listsAfter),
      nodesAfter: new Map(stored.nodesAfter),
    });
  }
  return steps;
}

/**
 * The steps the session's memory gives back (anything else: none), each stack cut where a
 * step does not fit or names a list that is not `usable` now.
 */
export function undoFromSession(
  value: unknown,
  usable: (listId: ListId) => boolean,
  maxSteps: number,
): { undo: UndoStep[]; redo: UndoStep[] } {
  if (!isRecord(value) || value.v !== 1) return { undo: [], redo: [] };
  return {
    undo: readStack(value.undo, usable, maxSteps),
    redo: readStack(value.redo, usable, maxSteps),
  };
}
