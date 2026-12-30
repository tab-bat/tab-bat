/**
 * What Tab-Bat does to the browser's windows and tabs (out of the tracker): opening
 * saved entries, closing them saved, moving tabs, groups and split views, undo and redo,
 * the next tab of a window that works through its tabs, imports. Each runs as a task in the
 * queue (or within one); the tree changes it makes are saved by the queue.
 *
 * The parts are in `browser-actions/` by topic, each around the shared background and the
 * parts it builds on; the decisions in them are pure functions next to them.
 */
import { createClosingActions } from './browser-actions/closing';
import { createFollowActions } from './browser-actions/follow';
import { createGroupActions } from './browser-actions/groups';
import { createImportActions } from './browser-actions/import';
import { createMoveActions } from './browser-actions/move';
import { createOpeningActions } from './browser-actions/opening';
import { createTabActions } from './browser-actions/tabs';
import { createUndoActions } from './browser-actions/undo';
import type { Background } from './context';

/** The actions, around the shared background; each part of it reads the tree from `bg.state`. */
export function createBrowserActions(bg: Background) {
  const tabs = createTabActions(bg);
  const groups = createGroupActions(bg, tabs);
  const opening = createOpeningActions(bg, { ...groups, ...tabs });
  const closing = createClosingActions(bg, { ...opening, ...tabs });
  const moving = createMoveActions(bg, { ...groups, ...opening, ...closing, naming: tabs.naming });
  const undo = createUndoActions(bg, { ...tabs, ...closing, ...groups, ...opening, ...moving });
  const follow = createFollowActions(bg, { ...opening, ...groups });
  const imports = createImportActions(bg, { ...tabs, ...closing, ...opening });
  return { ...tabs, ...groups, ...opening, ...closing, ...undo, ...moving, ...follow, ...imports };
}
