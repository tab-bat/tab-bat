/**
 * A list made private, to be taken out of older backups until that is done: a job per list,
 * kept on this device (ids and places only, nothing of the list), and the request that goes
 * to the other devices with the list's events so that each of them does the same once for
 * its own backups.
 *
 * The request is an event of a node of its own that has no kind (`type`): no version takes
 * such a node into a tree, shows it or sends it as deleted (it is not alive, see `materialize`),
 * and every version keeps it in the list's state and passes it on in snapshots. A version that
 * does not know requests so ignores it; one that does takes up the newest one it has not seen.
 *
 * Pure: the caller stores the jobs (an edit of the stored value) and runs them.
 */
import { isRecord, own } from '../guards';
import type { Hlc, RoomEvent, RoomState } from '../shared/crdt';
import type { LocationKind } from '../sync/location-backups';
import type { NodeId, ListId } from '../tree/types';

/** The field of a request's node: when it was asked for, on the device that asked. */
export const CLEANUP_REQUEST_FIELD = 'backupCleanupAt';

/** A list's cleanup on this device. Each part is there while it still waits. */
export interface CleanupJob {
  /** The storage locations whose daily backups of this device still wait. */
  waiting?: LocationKind[];
  /** The automatic backups in the browser still wait (cleaning them failed). */
  browser?: true;
  /** Asked for here, at this time: the request still has to go out with the list's events. */
  send?: number;
  /** The newest request from the list's events taken up here (its time stamp). */
  seen?: Hlc;
}

export type CleanupJobs = Record<ListId, CleanupJob>;

const PLACES: readonly LocationKind[] = ['local', 'webdav', 'server'];

/** The jobs as stored; anything else (damaged, from elsewhere) counts as none. */
export function cleanupJobsOf(value: unknown): CleanupJobs {
  if (!isRecord(value)) return {};
  const jobs: CleanupJobs = {};
  for (const [id, raw] of Object.entries(value)) {
    if (!isRecord(raw)) continue;
    const job: CleanupJob = {};
    if (Array.isArray(raw.waiting)) {
      const waiting = PLACES.filter((place) => (raw.waiting as unknown[]).includes(place));
      if (waiting.length > 0) job.waiting = waiting;
    }
    if (raw.browser === true) job.browser = true;
    if (typeof raw.send === 'number') job.send = raw.send;
    if (typeof raw.seen === 'string') job.seen = raw.seen;
    if (Object.keys(job).length > 0) jobs[id as ListId] = job;
  }
  return jobs;
}

/** Whether a job still has backups to clean here. */
export const isPending = (job: CleanupJob | undefined): boolean =>
  job !== undefined && (job.browser === true || (job.waiting?.length ?? 0) > 0);

/** What a list's job still waits for here, for the settings page: the browser first. */
export function waitingFor(job: CleanupJob | undefined): ('browser' | LocationKind)[] {
  if (!job) return [];
  return [...(job.browser ? (['browser'] as const) : []), ...(job.waiting ?? [])];
}

const union = (a: readonly LocationKind[] = [], b: readonly LocationKind[] = []) =>
  PLACES.filter((place) => a.includes(place) || b.includes(place));

/** The jobs with one list's job changed; the job left with nothing to do goes. */
function withJob(jobs: CleanupJobs, listId: ListId, job: CleanupJob): CleanupJobs {
  const next = { ...jobs };
  const kept: CleanupJob = {};
  if (job.waiting && job.waiting.length > 0) kept.waiting = job.waiting;
  if (job.browser) kept.browser = true;
  if (job.send !== undefined) kept.send = job.send;
  if (job.seen !== undefined) kept.seen = job.seen;
  if (Object.keys(kept).length > 0) next[listId] = kept;
  else delete next[listId];
  return next;
}

/**
 * Asked for here at `at`: the browser's backups and those in `places` (the storage locations
 * set up now, switched on or not), and the request for the other devices.
 */
export function requested(
  jobs: CleanupJobs,
  listId: ListId,
  places: readonly LocationKind[],
  at: number,
): CleanupJobs {
  const job = own(jobs, listId) ?? {};
  return withJob(jobs, listId, {
    ...job,
    waiting: union(job.waiting, places),
    browser: true,
    send: at,
  });
}

/**
 * The newest request in a list's events (its time stamp), or undefined. Only a node without a
 * kind carries one: an entry never does.
 */
export function newestRequest(state: RoomState): Hlc | undefined {
  let newest: Hlc | undefined;
  for (const node of state.values()) {
    if (own(node.fields, 'type') !== undefined) continue;
    const stamped = own(node.fields, CLEANUP_REQUEST_FIELD);
    if (stamped === undefined || stamped.value === null) continue;
    if (newest === undefined || stamped.hlc > newest) newest = stamped.hlc;
  }
  return newest;
}

/** Whether a request is newer than the newest one taken up or noted before. */
const isNew = (job: CleanupJob, newest: Hlc): boolean =>
  job.seen === undefined || job.seen < newest;

/** Whether a list's request is newer than the newest one taken up or noted before. */
export const isNewRequest = (jobs: CleanupJobs, listId: ListId, newest: Hlc): boolean =>
  isNew(own(jobs, listId) ?? {}, newest);

/**
 * A request from the list's events, read while the list is private here: a newer one than
 * taken up before makes this device clean its own backups once (the browser's and those in
 * `places`). Gives `jobs` itself otherwise.
 */
export function seenRequest(
  jobs: CleanupJobs,
  listId: ListId,
  newest: Hlc,
  places: readonly LocationKind[],
): CleanupJobs {
  const job = own(jobs, listId) ?? {};
  if (!isNew(job, newest)) return jobs;
  return withJob(jobs, listId, {
    ...job,
    waiting: union(job.waiting, places),
    browser: true,
    seen: newest,
  });
}

/**
 * A request from the list's events, read while the list is not private here: noted, nothing
 * cleaned. It was asked for during an earlier private time of the list; once the list is
 * private here again, only a request newer than this one cleans (a later plain "Make
 * private" asks for nothing). Gives `jobs` itself when it was known.
 */
export function requestNoted(jobs: CleanupJobs, listId: ListId, newest: Hlc): CleanupJobs {
  const job = own(jobs, listId) ?? {};
  if (!isNew(job, newest)) return jobs;
  return withJob(jobs, listId, { ...job, seen: newest });
}

/** The event that carries a request out: a node of its own, without a kind. */
export function requestEvent(node: NodeId, hlc: Hlc, at: number): RoomEvent {
  return { node, hlc, fields: { [CLEANUP_REQUEST_FIELD]: at } };
}

/**
 * The request asked for at `at` is in the list's packs as the event stamped `hlc`: it no
 * longer has to go out, and this device does not take it up again. A newer request asked for
 * meanwhile still goes.
 */
export function requestSent(jobs: CleanupJobs, listId: ListId, at: number, hlc: Hlc): CleanupJobs {
  const job = own(jobs, listId);
  if (!job) return jobs;
  const next: CleanupJob = { ...job };
  if (next.send === at) delete next.send;
  if (next.seen === undefined || next.seen < hlc) next.seen = hlc;
  return withJob(jobs, listId, next);
}

/** What one run did for a list: the browser's backups done, and the places done. */
export interface CleanupDone {
  browser: boolean;
  places: readonly LocationKind[];
}

/** The parts of a list's job that a run did take away; what waits stays. */
export function afterRun(jobs: CleanupJobs, listId: ListId, done: CleanupDone): CleanupJobs {
  const job = own(jobs, listId);
  if (!job) return jobs;
  const waiting = (job.waiting ?? []).filter((place) => !done.places.includes(place));
  const next: CleanupJob = { ...job, waiting };
  if (done.browser) delete next.browser;
  return withJob(jobs, listId, next);
}

/** A list's job once the list is public: only what was taken up stays. */
const publicJob = (job: CleanupJob): CleanupJob =>
  job.seen === undefined ? {} : { seen: job.seen };

/**
 * The jobs of the lists `ids`, made public here: each drops its job (its backups hold it in
 * the clear rightly), at once, so that a list deleted soon after is not taken out of them as
 * a list that went while private. Gives `jobs` itself when none of them has a job.
 */
export function madePublic(jobs: CleanupJobs, ids: readonly ListId[]): CleanupJobs {
  let next = jobs;
  for (const id of ids) {
    const job = own(jobs, id);
    if (job && JSON.stringify(publicJob(job)) !== JSON.stringify(job)) {
      next = withJob(next, id, publicJob(job));
    }
  }
  return next;
}

/**
 * The jobs for what is here now. A list no longer private drops its job (made public again,
 * its backups hold it in the clear rightly); what was taken up (`seen`) stays while the list
 * is here. A list that is gone (deleted or left here) keeps only the backups that still wait:
 * they still hold it in the clear, and cleaning them needs only its id. A storage location no
 * longer set up (`setUp`) drops out of every job; one only switched off stays, and waits until
 * it is on again. Gives `jobs` itself when nothing changes.
 */
export function tidiedJobs(
  jobs: CleanupJobs,
  lists: readonly { id: ListId; private?: boolean }[],
  setUp: readonly LocationKind[],
): CleanupJobs {
  let next = jobs;
  for (const [id, job] of Object.entries(jobs) as [ListId, CleanupJob][]) {
    const list = lists.find((l) => l.id === id);
    const waiting = (job.waiting ?? []).filter((p) => setUp.includes(p));
    let changed: CleanupJob;
    if (!list) changed = { waiting, ...(job.browser ? { browser: true as const } : {}) };
    else if (!list.private) changed = publicJob(job);
    else changed = { ...job, waiting };
    if (JSON.stringify(withJob({}, id, changed)[id]) === JSON.stringify(job)) continue;
    next = withJob(next, id, changed);
  }
  return next;
}
