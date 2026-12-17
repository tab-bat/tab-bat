import { describe, expect, it } from 'vitest';
import {
  applyEvents,
  Clock,
  emptyState,
  materialize,
  projections,
  stateEvents,
  diffEvents,
} from '../shared/crdt';
import { listId } from '../tree/test-tree';
import { ROOT_ID, type NodeId, type TreeNode } from '../tree/types';
import {
  afterRun,
  cleanupJobsOf,
  isPending,
  madePublic,
  newestRequest,
  requested,
  requestEvent,
  requestNoted,
  requestSent,
  seenRequest,
  tidiedJobs,
  waitingFor,
  type CleanupJobs,
} from './backup-cleanups';

const PLANS = listId('list-plans');
const OTHER = listId('list-other');

describe('a cleanup job', () => {
  it('asked for here: the browser and the storage locations switched on wait, the request goes out', () => {
    const jobs = requested({}, PLANS, ['webdav', 'server'], 5);
    expect(jobs).toEqual({ [PLANS]: { waiting: ['webdav', 'server'], browser: true, send: 5 } });
    expect(isPending(jobs[PLANS])).toBe(true);
    expect(waitingFor(jobs[PLANS])).toEqual(['browser', 'webdav', 'server']);
  });

  it('runs: what is done leaves it; what waits stays; nothing left, only the request', () => {
    let jobs = requested({}, PLANS, ['local', 'webdav'], 5);
    jobs = afterRun(jobs, PLANS, { browser: true, places: ['local'] });
    expect(jobs[PLANS]).toEqual({ waiting: ['webdav'], send: 5 });
    jobs = afterRun(jobs, PLANS, { browser: false, places: ['webdav'] });
    expect(isPending(jobs[PLANS])).toBe(false);
    expect(jobs[PLANS]).toEqual({ send: 5 });
    // Sent: what was taken up stays, so that this device does not take its own one up again.
    jobs = requestSent(jobs, PLANS, 5, 'h1');
    expect(jobs).toEqual({ [PLANS]: { seen: 'h1' } });
    expect(afterRun(jobs, OTHER, { browser: true, places: [] })).toBe(jobs);
  });

  it('a newer request asked for while one goes out still goes', () => {
    let jobs = requested({}, PLANS, [], 5);
    jobs = requested(jobs, PLANS, [], 9);
    jobs = requestSent(jobs, PLANS, 5, 'h1');
    expect(jobs[PLANS]?.send).toBe(9);
  });

  it('sent: what was taken up only moves forward', () => {
    // Moved back, an older request would be taken up again.
    expect(requestSent({ [PLANS]: { send: 5, seen: 'h5' } }, PLANS, 5, 'h3')).toEqual({
      [PLANS]: { seen: 'h5' },
    });
    expect(requestSent({ [PLANS]: { send: 5, seen: 'h1' } }, PLANS, 5, 'h3')).toEqual({
      [PLANS]: { seen: 'h3' },
    });
  });

  it('a request from elsewhere: taken up once, a newer one again', () => {
    let jobs = seenRequest({}, PLANS, 'h2', ['server']);
    expect(jobs[PLANS]).toEqual({ waiting: ['server'], browser: true, seen: 'h2' });
    jobs = afterRun(jobs, PLANS, { browser: true, places: ['server'] });
    expect(seenRequest(jobs, PLANS, 'h2', ['server'])).toBe(jobs);
    expect(seenRequest(jobs, PLANS, 'h1', ['server'])).toBe(jobs);
    expect(isPending(seenRequest(jobs, PLANS, 'h3', ['server'])[PLANS])).toBe(true);
  });

  it('a request read while the list is not private here: noted, nothing cleaned, then or later', () => {
    // Was a bug: asked for in an earlier private time and read only while the list was public
    // here, it was taken up once the list was private again, also by a plain "Make private".
    let jobs = requestNoted({}, PLANS, 'h2');
    expect(jobs).toEqual({ [PLANS]: { seen: 'h2' } });
    expect(requestNoted(jobs, PLANS, 'h1')).toBe(jobs);
    expect(requestNoted(jobs, PLANS, 'h2')).toBe(jobs);
    // Private again: the same request is not taken up; only a newer one cleans.
    expect(seenRequest(jobs, PLANS, 'h2', ['server'])).toBe(jobs);
    jobs = seenRequest(jobs, PLANS, 'h3', ['server']);
    expect(jobs[PLANS]).toEqual({ waiting: ['server'], browser: true, seen: 'h3' });
    // Noted while it waits: what waits stays.
    expect(requestNoted(jobs, PLANS, 'h4')[PLANS]).toEqual({
      waiting: ['server'],
      browser: true,
      seen: 'h4',
    });
  });

  it('tidied: a storage location no longer set up drops out, a list public drops its job, one gone keeps what waits', () => {
    const gone = listId('list-gone');
    const done = listId('list-done');
    const jobs: CleanupJobs = {
      [PLANS]: { waiting: ['local', 'webdav'], seen: 'h1' },
      [OTHER]: { waiting: ['local'], browser: true, send: 3, seen: 'h2' },
      [gone]: { waiting: ['local', 'webdav'], browser: true, send: 4, seen: 'h3' },
      [done]: { send: 4, seen: 'h3' },
    };
    const lists = [
      { id: PLANS, private: true },
      { id: OTHER, private: false },
    ];
    expect(tidiedJobs(jobs, lists, ['webdav'])).toEqual({
      [PLANS]: { waiting: ['webdav'], seen: 'h1' },
      [OTHER]: { seen: 'h2' },
      // Its backups still hold it: cleaned of it all the same. Its request cannot go out.
      [gone]: { waiting: ['webdav'], browser: true },
    });
    const still: CleanupJobs = { [PLANS]: { waiting: ['webdav'] } };
    expect(tidiedJobs(still, lists, ['webdav', 'local'])).toBe(still);
  });

  it('made public: the job goes at once, what was taken up stays; others are left as they are', () => {
    const jobs: CleanupJobs = {
      [PLANS]: { waiting: ['webdav'], browser: true, send: 3, seen: 'h1' },
      [OTHER]: { waiting: ['local'] },
    };
    expect(madePublic(jobs, [PLANS])).toEqual({
      [PLANS]: { seen: 'h1' },
      [OTHER]: { waiting: ['local'] },
    });
    const done: CleanupJobs = { [PLANS]: { seen: 'h1' } };
    expect(madePublic(done, [PLANS, listId('list-none')])).toBe(done);
  });

  it('as stored: only what a job can hold, anything else counts as none', () => {
    expect(cleanupJobsOf(undefined)).toEqual({});
    expect(cleanupJobsOf('x')).toEqual({});
    expect(
      cleanupJobsOf({
        [PLANS]: { waiting: ['local', 'nowhere', 'server'], browser: true, send: 4, seen: 'h' },
        [OTHER]: 'damaged',
        x: { browser: 'yes' },
      }),
    ).toEqual({ [PLANS]: { waiting: ['local', 'server'], browser: true, send: 4, seen: 'h' } });
  });
});

describe('the request in a list’s events', () => {
  const tab = (id: string): TreeNode =>
    ({
      id,
      type: 'tab',
      parentId: ROOT_ID,
      children: [],
      url: 'https://example.com/',
      title: 'T',
      pinned: false,
      active: false,
      chromeTabId: null,
    }) as TreeNode;

  it('the newest one is found; an entry never counts as one', () => {
    const state = emptyState();
    const clock = new Clock('dev-a');
    applyEvents(state, [
      { node: 't', hlc: clock.tick(), fields: { type: 'tab', backupCleanupAt: 1 } },
    ]);
    expect(newestRequest(state)).toBeUndefined();
    const first = requestEvent('r1' as NodeId, clock.tick(), 1);
    const second = requestEvent('r2' as NodeId, clock.tick(), 2);
    applyEvents(state, [second, first]);
    expect(newestRequest(state)).toBe(second.hlc);
  });

  it('a field cleared later is no request', () => {
    const state = emptyState();
    const clock = new Clock('dev-a');
    const request = requestEvent('r1' as NodeId, clock.tick(), 1);
    applyEvents(state, [
      request,
      { node: 'r2', hlc: clock.tick(), fields: { backupCleanupAt: null } },
    ]);
    expect(newestRequest(state)).toBe(request.hlc);
  });

  it('no version shows it, sends it as deleted or loses it: it travels on in the snapshot', () => {
    const state = emptyState();
    const clock = new Clock('dev-a');
    const nodes = new Map<NodeId, TreeNode>([
      [ROOT_ID, { id: ROOT_ID, type: 'root', parentId: null, children: ['t'] } as TreeNode],
      ['t', tab('t')],
    ]);
    const known = new Map();
    applyEvents(state, diffEvents(nodes, known, clock, state));
    const request = requestEvent('r' as NodeId, clock.tick(), 7);
    applyEvents(state, [request]);
    // Not in the shared tree, not among what the tree is compared with.
    const shared = materialize(state);
    expect([...shared.keys()].sort()).toEqual([ROOT_ID, 't']);
    expect(projections(shared).has('r')).toBe(false);
    // The tree as it is: nothing to send, the request not sent as deleted.
    expect(diffEvents(nodes, projections(shared), clock, state)).toEqual([]);
    // A snapshot carries it, with its own time.
    const again = emptyState();
    applyEvents(again, stateEvents(state));
    expect(newestRequest(again)).toBe(request.hlc);
  });
});
