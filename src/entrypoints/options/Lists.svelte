<script lang="ts">
  import { tick } from 'svelte';
  import { explainError } from '@/lib/errors';
  import { intlLocale, t } from '@/lib/i18n';
  import { agoText } from '@/lib/relative-time';
  import { devicesUsing, type RoomMember } from '@/lib/shared/presence';
  import { changedBy, usedElsewhere, type ListActivity } from '@/lib/lists/usage';
  import type { DeletionAsk } from '@/lib/lists/registry';
  import type { SettingsAnswer } from '@/lib/messages';
  import {
    arrivedListsSetting,
    backupCleanupsSetting,
    defaultListSetting,
    lastArchiveSizeSetting,
    MAX_ARCHIVE_SIZE,
    defaultPrivateListSetting,
    hiddenListsSetting,
    listDeletionAsksSetting,
    listKeyWrongSetting,
    lockedListsSetting,
    listsRekeyWaitingSetting,
    listJoinsSetting,
    listRequestsSetting,
    listsSetting,
    listStatusSetting,
    serverSetting,
    syncSetting,
    type ListStatus,
  } from '@/lib/settings';
  import type { ListEdit, ListInfo } from '@/lib/tree/lists';
  import { newListId, PRIVATE_LIST, type ListId } from '@/lib/tree/types';
  import { DEFAULT_ARCHIVE_SIZE, UNLIMITED_ARCHIVE } from '@/lib/tree/sync';
  import { askText, chooseAction, confirmAction } from '@/lib/ui/ask.svelte';
  import { archivedInList } from '@/lib/storage/read';
  import Section from './Section.svelte';
  import LeaveDialog from './LeaveDialog.svelte';
  import { downloadJson } from '@/lib/download';
  import { leaveCopyFileName, leaveWithCopy } from '@/lib/lists/leave';
  import type { BackupData } from '@/lib/backup';
  import type { BackupCleanup, NotReached } from '@/lib/background/backup-cleanup';
  import { inviteCode, type IncomingJoin, type OutgoingJoin } from '@/lib/background/list-join';
  import { privateListsWithoutKey } from '@/lib/lists/sealed-backup';
  import { cleanupJobsOf, waitingFor, type CleanupJobs } from '@/lib/lists/backup-cleanups';
  import { loadListKey } from '@/lib/sync/keystore';
  import { arrivedHere } from '@/lib/lists/arrived';
  import { placesSetUp } from '@/lib/sync/forget';
  import { follow } from './follow';

  /**
   * The lists: name, how each is loaded on this computer (active, read only, not
   * loaded), which one takes new windows, and making, renaming and deleting lists.
   */
  let lists = $state<ListInfo[]>(listsSetting.fallback);
  let status = $state<Record<string, ListStatus>>({});
  let defaultList = $state(defaultListSetting.fallback);
  /** Read once: before, a list with a job would look gone. */
  let listsRead = $state(false);
  void listsSetting.getValue().then((value) => {
    lists = value;
    listsRead = true;
  });
  void listStatusSetting.getValue().then((value) => (status = value));
  void defaultListSetting.getValue().then((value) => (defaultList = value));
  follow(listsSetting, (value) => (lists = value));
  /** Hidden on this computer: folded away below. */
  let hidden = $state<ListId[]>([]);
  // A key entered here that opened no private list: said once it is known.
  follow(listKeyWrongSetting, (at) => {
    if (at) message = { text: t.options.listKeyWrong, error: true };
  });
  /**
   * Lists locked here: private ones whose key here no longer fits, and public ones made
   * private elsewhere that no key here opens (`list.private` tells them apart).
   */
  let locked = $state<string[]>([]);
  void lockedListsSetting.getValue().then((value) => (locked = value));
  follow(lockedListsSetting, (value) => (locked = value));
  /** Lists whose key change waits: this device has not read them, so nothing went out. */
  let keyChangeWaits = $state<Record<string, boolean>>({});
  void listsRekeyWaitingSetting.getValue().then((value) => (keyChangeWaits = value));
  follow(listsRekeyWaitingSetting, (value) => (keyChangeWaits = value));
  /**
   * Whether this list's key can change here: loaded, not locked, and no key change of it
   * waiting. A key change replaces the list in the storage locations with what was read here.
   */
  const keyCanChange = (id: ListId) =>
    statusOf(id) !== 'unloaded' && !locked.includes(id) && keyChangeWaits[id] === undefined;
  /** Private lists whose key is not on this device: backups and exports here leave them out. */
  let keyless = $state<ListId[]>([]);
  $effect(() => {
    // Again when the lists or the locked ones change (a key entered, a list joined or left).
    void locked;
    void privateListsWithoutKey(lists, loadListKey).then((ids) => (keyless = ids));
  });
  void hiddenListsSetting.getValue().then((value) => (hidden = value));
  follow(hiddenListsSetting, (value) => (hidden = value));
  const shown = $derived(lists.filter((list) => !hidden.includes(list.id)));
  const tucked = $derived(lists.filter((list) => hidden.includes(list.id)));
  follow(listStatusSetting, (value) => (status = value));
  follow(defaultListSetting, (value) => (defaultList = value));
  /**
   * Lists that arrived later and are still not loaded (decision 0008): a line above the rows
   * says how many, and their rows say "New here", until the note is hidden (here or in the
   * Tab-Bat window) or a status is chosen for them. Stored by the background, read checked.
   */
  let arrivedStored = $state<unknown>([]);
  void arrivedListsSetting.getValue().then((value) => (arrivedStored = value));
  follow(arrivedListsSetting, (value) => (arrivedStored = value));
  const arrived = $derived(arrivedHere(arrivedStored, lists, status, hidden));
  async function hideArrived() {
    message = undefined;
    try {
      await ask({ type: 'lists-arrived-seen', listIds: arrived });
    } catch (error) {
      fail(error);
      return;
    }
    // The button goes with the line: the focus comes to the section's title, not the page.
    await tick();
    document.querySelector<HTMLElement>('#lists button.title')?.focus();
  }

  let newName = $state('');
  let takeOpen = $state(false);
  let message = $state<{ text: string; error?: boolean } | undefined>();
  /** A list about to stop being active while windows of it are open: what should happen. */
  let asking = $state<{ list: ListInfo; to: ListStatus; open: number } | undefined>();

  const label = (list: ListInfo) => list.name || t.options.listMain;
  const statusOf = (id: ListId): ListStatus => status[id] ?? 'active';
  const activeCount = $derived(lists.filter((list) => statusOf(list.id) === 'active').length);

  async function ask<T>(request: object): Promise<T> {
    const reply = (await browser.runtime.sendMessage(request)) as SettingsAnswer<T> | undefined;
    if (!reply) throw new Error(t.options.syncNotRunning);
    if (!reply.ok) throw new Error(reply.error);
    return reply.value;
  }
  /**
   * A change of the lists, made by the background on the lists it has: this page's copy may
   * lack a list that just arrived, and writing it back whole would delete that list.
   */
  const edit = (change: ListEdit) => ask<void>({ type: 'lists-edit', edit: change });
  // Which devices a list is active on, and when they were seen (after 0.47.0). Empty while
  // there is no storage location: then no device reports anything.
  let devices = $state<RoomMember[]>([]);
  /** When each list was changed last and by whom, from its events. */
  let activity = $state<ListActivity[]>([]);
  let now = $state(Date.now());
  async function loadDevices() {
    // ignore: the background does not answer: no devices are shown; shown again on the next change.
    devices = await ask<RoomMember[]>({ type: 'devices' }).catch(() => []);
    // ignore: the background does not answer: no activity is shown.
    activity = await ask<ListActivity[]>({ type: 'list-activity' }).catch(() => []);
    now = Date.now();
  }
  const activityOf = (id: string) => activity.find((a) => a.listId === id);
  /** "changed 2 hours ago on Laptop · Chrome". */
  function lastChanged(listId: string): string | undefined {
    const entry = activityOf(listId);
    const by = changedBy(entry, devices);
    if (!by || entry?.changedAt === undefined) return undefined;
    const ago = agoText(entry.changedAt, now, intlLocale());
    return t.options.listChanged(
      ago,
      by.kind === 'self'
        ? t.options.deviceThisOne
        : by.kind === 'device'
          ? by.label
          : t.options.listChangedElsewhere,
    );
  }
  /** Lists another device deleted that are in use here: the user decides. */
  let deletionAsks = $state<DeletionAsk[]>([]);
  void listDeletionAsksSetting.getValue().then((value) => (deletionAsks = value));
  follow(listDeletionAsksSetting, (value) => (deletionAsks = value));
  const askOf = (id: string) => deletionAsks.find((a) => a.listId === id);
  async function keepDeleted(list: ListInfo) {
    message = undefined;
    try {
      await ask({ type: 'lists-keep-deleted', listId: list.id });
      message = { text: t.options.listKeptDeleted(label(list)) };
    } catch (error) {
      fail(error);
    }
  }
  void loadDevices();
  const devicesTimer = setInterval(() => void loadDevices(), 30_000);
  $effect(() => () => clearInterval(devicesTimer));
  function usedBy(listId: ListId): string {
    const using = devicesUsing(devices, listId);
    if (using.length === 0) return t.options.listUsedByNoneSeen;
    return t.options.listUsedBy(
      using
        .map((device) =>
          device.self
            ? t.options.deviceThisOne
            : `${device.name} · ${device.browser} (${t.options.deviceSeen(agoText(device.seenAt, now, intlLocale()))})`,
        )
        .join(', '),
    );
  }

  const fail = (error: unknown) => (message = { text: explainError(error), error: true });

  /** Gives whether it happened or waits for the question; false if it was refused. */
  async function setStatus(list: ListInfo, to: ListStatus): Promise<boolean> {
    message = undefined;
    if (to !== 'active' && statusOf(list.id) === 'active') {
      if (activeCount <= 1) {
        message = { text: t.options.listOneActive, error: true };
        return false;
      }
      // Not known whether it has open windows: nothing changes, and the user is told, as
      // they would otherwise leave the list without the question what becomes of them.
      const open = await ask<number>({ type: 'lists-open-windows', listId: list.id }).catch(
        (error: unknown) => {
          fail(error);
          return undefined;
        },
      );
      if (open === undefined) return false;
      if (open > 0) {
        asking = { list, to, open };
        return true;
      }
    }
    try {
      await apply(list, to);
    } catch (error) {
      fail(error);
      return false;
    }
    return true;
  }

  /**
   * Made by the background on the status as it is there, like every change of the lists:
   * this page's copy may be older (a list set to not loaded by the sync a moment ago, the
   * first read not back yet), and writing it back whole would undo that for other lists.
   * The background also gives new windows another list when theirs stops being active.
   */
  const apply = (list: ListInfo, to: ListStatus) =>
    ask<void>({ type: 'lists-status', listId: list.id, status: to });

  /** The answer to the question: close the open windows (saved), or keep them in the default list. */
  async function answer(close: boolean) {
    const question = asking;
    asking = undefined;
    if (!question) return;
    try {
      if (close) await ask({ type: 'lists-close-open', listId: question.list.id });
      await apply(question.list, question.to);
    } catch (error) {
      fail(error);
    }
  }

  async function create() {
    const name = newName.trim();
    if (!name) return;
    message = undefined;
    const id = newListId();
    // The size chosen last for a list, remembered without a setting of its own.
    const archiveSize = (await lastArchiveSizeSetting.getValue()) ?? DEFAULT_ARCHIVE_SIZE;
    try {
      await edit({ kind: 'create', id, name, archiveSize });
    } catch (error) {
      fail(error);
      return;
    }
    if (takeOpen) await ask({ type: 'lists-take-open', listId: id }).catch(fail);
    newName = '';
    takeOpen = false;
    message = { text: t.options.listCreated(name) };
  }

  async function rename(list: ListInfo) {
    const name = (
      await askText({
        title: t.options.listRenamePrompt,
        value: label(list),
        action: t.options.listRenameAction,
      })
    )?.trim();
    if (!name || name === list.name) return;
    await edit({ kind: 'rename', listId: list.id, name }).catch(fail);
  }

  /** How many closed windows a list keeps: its own choice, the only one. */
  type ArchiveMode = 'limit' | 'all' | 'off';
  const archiveModeOf = (size: number | undefined): ArchiveMode =>
    size === UNLIMITED_ARCHIVE ? 'all' : size === 0 ? 'off' : 'limit';
  /** The number typed for "keep the last", per list, also while another mode is chosen. */
  let limits = $state<Record<string, number>>({});
  const limitOf = (list: ListInfo) =>
    limits[list.id] ??
    (list.archiveSize && list.archiveSize > 0 ? list.archiveSize : DEFAULT_ARCHIVE_SIZE);

  /** Sets a list's archive size; deleting windows needs a yes first. False if declined. */
  async function setArchive(list: ListInfo, size: number): Promise<boolean> {
    if (size !== UNLIMITED_ARCHIVE) {
      // Not known how many would go: nothing changes, and the user is told.
      const archived = await archivedInList(list.id).catch((error: unknown) => {
        fail(error);
        return undefined;
      });
      if (archived === undefined) return false;
      const dropped = archived - size;
      if (
        dropped > 0 &&
        !(await confirmAction({
          title: t.options.listArchiveConfirmTitle(label(list)),
          text:
            size === 0
              ? t.options.confirmArchiveOff(archived)
              : t.options.confirmArchiveShrink(archived, dropped),
          action: t.options.listArchiveConfirmAction,
          danger: true,
        }))
      ) {
        return false;
      }
    }
    await lastArchiveSizeSetting.setValue(size);
    try {
      await edit({ kind: 'archive', listId: list.id, size });
    } catch (error) {
      fail(error);
      return false;
    }
    return true;
  }

  async function chooseArchive(list: ListInfo, mode: ArchiveMode, radios: HTMLElement) {
    const size = mode === 'all' ? UNLIMITED_ARCHIVE : mode === 'off' ? 0 : limitOf(list);
    if (await setArchive(list, size)) return;
    // Declined: the mode that still applies.
    for (const radio of radios.querySelectorAll<HTMLInputElement>('input[type=radio]')) {
      radio.checked = radio.value === archiveModeOf(list.archiveSize);
    }
  }

  async function changeLimit(list: ListInfo, input: HTMLInputElement) {
    const size = Math.max(1, Math.min(MAX_ARCHIVE_SIZE, Math.floor(Number(input.value) || 1)));
    limits[list.id] = size;
    if (!(await setArchive(list, size))) input.value = String(list.archiveSize ?? size);
  }

  // --- Private lists ---------------------------------------------------------------

  /** The list whose private settings are open, and a key shown to write down. */
  let privateOpen = $state<string | undefined>();
  /**
   * The lists whose entries are kept on this device while not active here, as the background
   * has them: one never active here is in no backup or export made here. Asked again when a
   * list's settings open and when a status changes.
   */
  let keptHere = $state<ListId[] | undefined>();
  const keptNow = () =>
    // ignore: not known: nothing is said about the list (the question falls back to the plain one).
    ask<ListId[]>({ type: 'lists-kept-here' }).catch(() => undefined);
  $effect(() => {
    void status;
    if (privateOpen === undefined) return;
    void keptNow().then((ids) => (keptHere = ids));
  });
  /** Whether a storage location is set up here: only then does one hold a list's entries. */
  let locationsHere = $state(false);
  const readLocations = async () => {
    locationsHere =
      placesSetUp(await syncSetting.getValue(), await serverSetting.getValue()).length > 0;
  };
  void readLocations();
  follow(syncSetting, () => void readLocations());
  follow(serverSetting, () => void readLocations());
  /** Not active here, and nothing of it kept here: no backup or export made here holds it. */
  const nothingHere = (id: ListId, kept: readonly ListId[] | undefined) =>
    kept !== undefined && statusOf(id) !== 'active' && !kept.includes(id);
  let keyShown = $state<{ listId: string; code: string; fresh: boolean } | undefined>();
  let keyPanel = $state<HTMLElement | undefined>();
  /**
   * A list whose new key is to take the focus: the button that asked is gone, and the key is
   * what comes next, at the end of the list's panel, below the fold. Once the page shows the
   * list as private: that adds lines above the key, which would push it out of view again.
   */
  let focusKey = $state<string | undefined>();
  $effect(() => {
    const id = focusKey;
    if (!id || !keyPanel || !lists.find((list) => list.id === id)?.private) return;
    focusKey = undefined;
    keyPanel.focus({ preventScroll: true });
    keyPanel.scrollIntoView({ block: 'nearest' });
  });
  /** How taking a list just made private out of older backups goes, next to its new key. */
  let cleaned = $state<{ listId: string; text: string; error?: boolean } | undefined>();
  let cleanedLine = $state<HTMLElement | undefined>();
  let enteredKey = $state('');

  async function makePrivate(list: ListInfo, on: boolean) {
    message = undefined;
    const question = !on
      ? t.options.listPublicConfirm(label(list), Boolean(list.openPrivately))
      : list.private
        ? t.options.listNewKeyConfirm(label(list))
        : t.options.listPrivateConfirm(label(list));
    const action = !on
      ? t.options.listMakePublic
      : list.private
        ? t.options.listNewKey
        : t.options.listMakePrivate;
    // Made private: the second way also takes it out of this device's older backups, which
    // cannot be undone; so that way is the red one, and the focus starts on cancel.
    let clean = false;
    if (on && !list.private) {
      const choice = await chooseAction({
        title: label(list),
        text: question,
        action: t.options.listMakePrivateClean,
        alternative: action,
        danger: true,
      });
      if (!choice) return;
      clean = choice === 'action';
    } else if (
      !(await confirmAction({ title: label(list), text: question, action, danger: !on }))
    ) {
      return;
    }
    try {
      const code = await ask<string | undefined>({
        type: 'lists-private',
        listId: list.id,
        private: on,
      });
      keyShown = code ? { listId: list.id, code, fresh: true } : undefined;
      privateOpen = list.id;
      cleaned = undefined;
    } catch (error) {
      fail(error);
      return;
    }
    if (keyShown) focusKey = list.id;
    if (clean) await cleanBackups(list);
  }

  /** What a cleanup waits for, as the user knows it. */
  const placeLabel = (where: NotReached) =>
    where.place === 'browser'
      ? t.options.listCleanBrowser
      : where.place === 'locations'
        ? t.options.listCleanLocations
        : where.place === 'webdav'
          ? t.options.lineWebdav(where.name)
          : where.place === 'local'
            ? t.options.lineLocal(where.name)
            : t.options.lineServer(where.name);

  /** Lists still to be taken out of older backups here: what each one waits for. */
  let cleanups = $state<CleanupJobs>({});
  void backupCleanupsSetting.getValue().then((value) => (cleanups = cleanupJobsOf(value)));
  follow(backupCleanupsSetting, (value) => (cleanups = cleanupJobsOf(value)));
  function cleanupWaiting(listId: ListId): string | undefined {
    const places = waitingFor(cleanups[listId]);
    if (places.length === 0) return undefined;
    return t.options.listCleanWaiting(places.map((place) => placeLabel({ place })));
  }
  /** Lists deleted or left here whose backups still wait: they have no row of their own. */
  const cleanupGone = $derived.by(() => {
    if (!listsRead) return undefined;
    const gone = Object.entries(cleanups).filter(
      ([id, job]) => waitingFor(job).length > 0 && !lists.some((list) => list.id === id),
    );
    if (gone.length === 0) return undefined;
    const places = [...new Set(gone.flatMap(([, job]) => waitingFor(job)))];
    return t.options.listCleanWaitingGone(
      gone.length,
      places.map((place) => placeLabel({ place })),
    );
  });

  /** Takes a list just made private out of this device's older backups, and says how it went. */
  /** Drops a key change that waits: the list becomes what the storage locations hold. */
  async function cancelKeyChange(list: ListInfo) {
    message = undefined;
    try {
      await ask<void>({ type: 'lists-key-change-cancel', listId: list.id });
      message = { text: t.options.listKeyChangeCancelled(label(list)) };
    } catch (error) {
      fail(error);
    }
  }

  async function cleanBackups(list: ListInfo) {
    // Said in the section's live region, and next to the new key, where the user looks.
    const say = async (said: { text: string; error?: boolean }) => {
      message = said;
      cleaned = { listId: list.id, ...said };
      await tick();
      cleanedLine?.scrollIntoView({ block: 'nearest' });
    };
    await say({ text: t.options.listCleaning(label(list)) });
    try {
      const done = await ask<BackupCleanup>({ type: 'lists-clean-backups', listId: list.id });
      const notReached = done.notReached.map(placeLabel);
      await say({
        text: t.options.listCleaned(label(list), done.changed, done.failed, notReached),
        error: done.failed > 0 || notReached.length > 0,
      });
    } catch (error) {
      await say({ text: explainError(error), error: true });
    }
  }

  async function showKey(list: ListInfo) {
    message = undefined;
    try {
      const code = await ask<string>({ type: 'lists-key', listId: list.id });
      keyShown = { listId: list.id, code, fresh: false };
    } catch (error) {
      fail(error);
    }
  }

  /** An invitation code (TBL-…) asks to join; a key (TBK-…) is tried on the private lists. */
  async function enterKey() {
    message = undefined;
    const code = enteredKey.trim();
    const invite = /^tbl-/i.test(code);
    try {
      await ask({ type: invite ? 'lists-join' : 'lists-enter-key', code });
      enteredKey = '';
      // A request to join shows below the field until it is answered.
      if (!invite) message = { text: t.options.listKeyEntered };
    } catch (error) {
      fail(error);
    }
  }

  // Requests to join: this device's own, and those of other devices.
  let outgoing = $state<OutgoingJoin[]>([]);
  let incoming = $state<IncomingJoin[]>([]);
  void listJoinsSetting.getValue().then((value) => (outgoing = value));
  void listRequestsSetting.getValue().then((value) => (incoming = value));
  follow(listJoinsSetting, (value) => (outgoing = value));
  follow(listRequestsSetting, (value) => (incoming = value));
  // While one is open: rounds more often, so that the answer arrives soon.
  $effect(() => {
    if (outgoing.length === 0 && incoming.length === 0) return;
    const timer = setInterval(
      // ignore: the next tick asks again.
      () => void browser.runtime.sendMessage({ type: 'sync-now' }).catch(() => undefined),
      3000,
    );
    return () => clearInterval(timer);
  });
  const listLabel = (id: string) => {
    const list = lists.find((l) => l.id === id);
    return list ? label(list) : '';
  };
  async function joinStep(type: string, id: string) {
    message = undefined;
    await ask({ type, id }).catch(fail);
  }

  /** A private list's windows open as private windows. */
  async function setOpenPrivately(list: ListInfo, on: boolean) {
    await edit({ kind: 'open-privately', listId: list.id, on }).catch(fail);
  }

  /** Where new private windows go. */
  let defaultPrivate = $state('private');
  void defaultPrivateListSetting.getValue().then((value) => (defaultPrivate = value));
  follow(defaultPrivateListSetting, (value) => (defaultPrivate = value));
  const privateTargets = $derived(lists.filter((l) => l.private && l.openPrivately));

  async function hide(list: ListInfo, on: boolean) {
    message = undefined;
    if (on) {
      // The setting comes back here only later: what `setStatus` says counts, not `status`.
      if (statusOf(list.id) !== 'unloaded' && !(await setStatus(list, 'unloaded'))) return;
    }
    const next = $state.snapshot(hidden).filter((id) => id !== list.id);
    await hiddenListsSetting.setValue(on ? [...next, list.id] : next);
    // Set aside by the user: the note on it as a list that arrived has done its work, and it
    // does not come back as new when shown again.
    // ignore: not told: the list is hidden all the same; its note stays until closed.
    if (on) await ask({ type: 'lists-arrived-seen', listIds: [list.id] }).catch(() => undefined);
  }

  let leaveDialog = $state<LeaveDialog>();

  /**
   * A private list goes from this device only. The copy first, and the list goes only once
   * the user says the file is saved: the page cannot see whether the browser saved it.
   */
  async function leave(list: ListInfo) {
    message = undefined;
    if (lists.length <= 1 || !leaveDialog) return;
    // No entry of it on this device (not in the tree, parked or read into its record), or one
    // that cannot be read: no copy is offered, it would be empty, and the dialog says why.
    const holds = await ask<'entries' | 'empty' | 'damaged'>({
      type: 'lists-leave-copy',
      listId: list.id,
    })
      // ignore: not known: the copy is offered, as before; making it says what went wrong.
      .catch(() => 'entries' as const);
    const copy = await leaveDialog.open({
      id: list.id,
      name: label(list),
      openPrivately: Boolean(list.openPrivately),
      ...(holds === 'entries' ? {} : { noCopy: holds }),
    });
    if (!copy) return;
    try {
      const result = await leaveWithCopy(copy, {
        exportCopy: (made) =>
          ask<BackupData>({ type: 'lists-export-leaving', listId: list.id, copy: made }),
        save: (backup) => downloadJson(backup, leaveCopyFileName(new Date())),
        confirmSaved: () =>
          confirmAction({
            title: t.options.leaveSavedTitle,
            text: t.options.leaveSavedText(label(list)),
            action: t.options.leaveSavedAction,
            danger: true,
          }),
        leave: () => ask({ type: 'lists-leave', listId: list.id }).then(() => undefined),
      });
      message = {
        text:
          result === 'left'
            ? t.options.listLeft(label(list))
            : t.options.listLeaveKept(label(list)),
      };
    } catch (error) {
      fail(error);
    }
  }

  async function remove(list: ListInfo) {
    if (lists.length <= 1) return;
    // Where its windows can go instead: the list's head in the tree, shown with another
    // active list beside it.
    const moveFirst =
      statusOf(list.id) === 'active' && activeCount > 1 ? ` ${t.options.listDeleteMoveFirst}` : '';
    const isPrivate = list.private || list.openPrivately;
    const windowsGo = t.options.listPrivateWindowsGo(Boolean(list.openPrivately));
    // Never active here: the backup made first holds none of it, and the deletion goes to the
    // devices that have it. Said, with the way that touches no other device first.
    const notHere = !askOf(list.id) && nothingHere(list.id, await keptNow());
    const question = notHere
      ? isPrivate
        ? t.options.listDeletePrivateNotHereConfirm(label(list))
        : t.options.listDeleteNotHereConfirm(label(list))
      : (isPrivate
          ? `${t.options.listDeletePrivateConfirm(label(list))} ${windowsGo}`
          : t.options.listDeleteConfirm(label(list))) + moveFirst;
    // Maybe in use elsewhere: said, and first the way that touches no other device.
    const inUse =
      !askOf(list.id) && usedElsewhere(list.id, activityOf(list.id), devices, Date.now());
    if (inUse || notHere) {
      const choice = await chooseAction({
        title: t.options.listDeleteTitle(label(list)),
        text: inUse
          ? `${t.options.listDeleteInUse(lastChanged(list.id) ?? usedBy(list.id))} ${question}`
          : question,
        action: t.options.listDeleteEverywhere,
        // None of its entries in this device's backups: hiding keeps the list and its key here. "Leave …" (its own
        // button) could take the key from what may be the last device that has it.
        alternative: list.private && !notHere ? t.options.listLeave : t.options.listHide,
        danger: true,
      });
      if (choice === 'alternative') {
        if (list.private && !notHere) await leave(list);
        else await hide(list, true);
        return;
      }
      if (choice !== 'action') return;
    } else if (
      !(await confirmAction({
        title: t.options.listDeleteTitle(label(list)),
        text: askOf(list.id)
          ? t.options.listDeleteAsked(label(list)) + (isPrivate ? ` ${windowsGo}` : '')
          : question,
        action: t.options.listDeleteAction,
        danger: true,
      }))
    ) {
      return;
    }
    try {
      await ask({ type: 'lists-delete', listId: list.id });
      message = { text: t.options.listDeleted(label(list)) };
    } catch (error) {
      fail(error);
    }
  }

  async function moveUp(list: ListInfo) {
    await edit({ kind: 'move-up', listId: list.id }).catch(fail);
  }

  // --- For the search in the settings -------------------------------------------------

  /** What "More …" of a list shows for it as it is now (a test compares it with the panel). */
  const behindMore = (list: ListInfo): string[] => [
    t.options.listRename,
    t.options.listMoveUp,
    t.options.listArchiveLegend,
    ...(list.private ? [t.options.listOpenPrivately, t.options.listShowKey] : []),
    ...(keyCanChange(list.id)
      ? list.private
        ? [t.options.listNewKey, t.options.listMakePublic]
        : [t.options.listMakePrivate]
      : []),
    t.options.listHide,
    ...(list.private && lists.length > 1 ? [t.options.listLeave] : []),
    t.options.listDelete,
  ];
  /**
   * The search leads to "More …" of the first list that has an entry there, not to every
   * list's: by list, the names only it has so far.
   */
  const searchNames = $derived.by(() => {
    const named: string[] = [];
    return new Map(
      shown.map((list) => {
        const names = behindMore(list).filter((name) => !named.includes(name));
        named.push(...names);
        return [list.id, names.join('\n')];
      }),
    );
  });
</script>

<Section id="lists" title={t.options.lists}>
  <p class="intro">{t.options.listsIntro}</p>
  {#if arrived.length > 0}
    <p class="arrived">
      <span>{t.options.listsArrived(arrived.length)}</span>
      <button type="button" class="btn" onclick={() => void hideArrived()}>
        {t.options.listsArrivedHide}
      </button>
    </p>
  {/if}
  <ul class="lists" data-no-search>
    {#each shown as list (list.id)}
      {@const index = lists.indexOf(list)}
      <li class="row" class:open={privateOpen === list.id}>
        <label class="default" title={t.options.listDefault}>
          <input
            type="radio"
            name="default-list"
            data-search-names={list.id === shown[0]?.id ? t.options.listDefault : undefined}
            checked={defaultList === list.id}
            disabled={statusOf(list.id) !== 'active'}
            onchange={() => void defaultListSetting.setValue(list.id)}
          />
          <span class="sr-only">{t.options.listDefault}</span>
        </label>
        <span class="name">
          <strong>
            {label(list)}{#if list.private}<span class="lock" aria-label={t.options.listPrivate}>
                &nbsp;🔒
              </span>{/if}
          </strong>
          {#if arrived.includes(list.id)}
            <span class="new-here">{t.options.listNewHere}</span>
          {/if}
          {#if devices.length > 0}
            <span class="used-by">{usedBy(list.id)}</span>
          {/if}
          {#if lastChanged(list.id)}
            <span class="used-by">{lastChanged(list.id)}</span>
          {/if}
        </span>
        <select
          aria-label={t.options.listStatusLabel(label(list))}
          data-search-names={list.id === shown[0]?.id ? t.options.listStatusSearch : undefined}
          value={statusOf(list.id)}
          onchange={(event) => {
            const select = event.currentTarget;
            // The choice shows what is true, also while a question is not answered yet.
            void setStatus(list, select.value as ListStatus).then(
              () => (select.value = statusOf(list.id)),
            );
          }}
        >
          <option value="active">{t.options.listActive}</option>
          <option value="passive">{t.options.listPassive}</option>
          <option value="unloaded">{t.options.listUnloaded}</option>
        </select>
        <button
          type="button"
          class="btn"
          aria-expanded={privateOpen === list.id}
          data-search-names={searchNames.get(list.id)}
          onclick={() => {
            privateOpen = privateOpen === list.id ? undefined : list.id;
            keyShown = undefined;
            cleaned = undefined;
            focusKey = undefined;
          }}
        >
          {t.options.listMore}
        </button>
      </li>
      {#if askOf(list.id)}
        {@const asked = askOf(list.id)!}
        <!-- Deleted on another device, in use here: kept until decided. -->
        <li class="panel">
          <p class="message error">
            {t.options.listDeletedThere(
              label(list),
              asked.deletedBy ?? t.options.listChangedElsewhere,
              agoText(asked.deletedAt, now, intlLocale()),
            )}
          </p>
          <div class="buttons">
            <button type="button" class="btn btn-primary" onclick={() => void keepDeleted(list)}>
              {t.options.listKeepDeleted}
            </button>
            <button type="button" class="btn btn-danger" onclick={() => void remove(list)}>
              {t.options.listDeleteHereToo}
            </button>
          </div>
        </li>
      {/if}
      {#if locked.includes(list.id) && !list.private}
        <!-- Public here, made private elsewhere: it never had a key here, and this device's
             backups hold it as it is here, readable. -->
        <li class="panel">
          <p class="message error">{t.options.listLockedMadePrivate}</p>
          <p class="hint">{t.options.listLockedMadePrivateBackups}</p>
        </li>
      {:else if locked.includes(list.id)}
        <!-- Private here, its key no longer fits: kept, but not synced; what to do next. -->
        <li class="panel">
          <p class="message error">{t.options.listLocked}</p>
          {#if !keyless.includes(list.id)}
            <p class="hint">{t.options.listLockedBackups}</p>
          {/if}
        </li>
      {/if}
      {#if keyChangeWaits[list.id] !== undefined}
        <!-- Its key changed here before this device read it: nothing went out. -->
        <li class="panel">
          <p class="message error">{t.options.listKeyChangeWaits}</p>
          <div class="buttons">
            <button type="button" class="btn" onclick={() => void cancelKeyChange(list)}>
              {t.options.listKeyChangeCancel}
            </button>
          </div>
        </li>
      {/if}
      {#if keyless.includes(list.id)}
        <!-- Never in the clear: without its key here, backups and exports go without it. -->
        <li class="panel">
          <p class="message error">{t.options.listWithoutKey}</p>
        </li>
      {/if}
      {#if cleanupWaiting(list.id)}
        <!-- Made private and to be taken out of older backups: what still waits, until done. -->
        <li class="panel">
          <p class="hint cleanup-waiting">{cleanupWaiting(list.id)}</p>
        </li>
      {/if}
      {#if privateOpen === list.id}
        <li class="panel">
          {#if nothingHere(list.id, keptHere)}
            <!-- Never active here: only the storage locations hold its entries. -->
            <p class="hint">{t.options.listNothingHere(locationsHere)}</p>
          {/if}
          <div class="buttons">
            <button type="button" class="btn" onclick={() => void rename(list)}>
              {t.options.listRename}
            </button>
            <button
              type="button"
              class="btn"
              disabled={index === 0}
              onclick={() => void moveUp(list)}
            >
              {t.options.listMoveUp}
            </button>
          </div>
          <fieldset class="archive">
            <legend>{t.options.listArchiveLegend}</legend>
            <!-- What the archive is: here, where its size is chosen. -->
            <p class="hint">{t.options.archiveIntro}</p>
            <label>
              <input
                type="radio"
                name="archive-{list.id}"
                value="limit"
                checked={archiveModeOf(list.archiveSize) === 'limit'}
                onchange={(event) =>
                  void chooseArchive(list, 'limit', event.currentTarget.closest('fieldset')!)}
              />
              <span>
                {t.options.keepLastBefore}
                <input
                  type="number"
                  min="1"
                  max={MAX_ARCHIVE_SIZE}
                  value={limitOf(list)}
                  disabled={archiveModeOf(list.archiveSize) !== 'limit'}
                  onchange={(event) => void changeLimit(list, event.currentTarget)}
                  aria-label={t.options.archiveCount}
                />
                {t.options.keepLastAfter}
              </span>
            </label>
            <label>
              <input
                type="radio"
                name="archive-{list.id}"
                value="all"
                checked={archiveModeOf(list.archiveSize) === 'all'}
                onchange={(event) =>
                  void chooseArchive(list, 'all', event.currentTarget.closest('fieldset')!)}
              />
              {t.options.keepAll}
            </label>
            <label>
              <input
                type="radio"
                name="archive-{list.id}"
                value="off"
                checked={archiveModeOf(list.archiveSize) === 'off'}
                onchange={(event) =>
                  void chooseArchive(list, 'off', event.currentTarget.closest('fieldset')!)}
              />
              {t.options.noArchive}
              <span class="hint">{t.options.noArchiveHint}</span>
            </label>
          </fieldset>
          <p class="hint">{list.private ? t.options.listPrivateOn : t.options.listPrivateOff}</p>
          {#if list.private}
            <label class="open-privately">
              <input
                type="checkbox"
                checked={list.openPrivately ?? false}
                onchange={(event) => void setOpenPrivately(list, event.currentTarget.checked)}
              />
              <span>
                {t.options.listOpenPrivately}<br /><span class="hint">
                  {t.options.listOpenPrivatelyHint}
                </span>
              </span>
            </label>
          {/if}
          {#if locked.includes(list.id)}
            <!-- Locked: the key of now is elsewhere; the lock text above says how to get past it. -->
            <p class="hint">{t.options.listKeyLockedHint}</p>
          {:else if statusOf(list.id) === 'unloaded'}
            <!-- A key change empties the storage locations and sends the list anew from what
                 this device read of it: nothing, for a list not loaded here. -->
            <p class="hint">{t.options.listKeyNeedsLoaded}</p>
          {/if}
          <div class="buttons">
            {#if list.private}
              <button class="btn" type="button" onclick={() => void showKey(list)}>
                {t.options.listShowKey}
              </button>
              {#if keyCanChange(list.id)}
                <button class="btn" type="button" onclick={() => void makePrivate(list, true)}>
                  {t.options.listNewKey}
                </button>
                <button class="btn" type="button" onclick={() => void makePrivate(list, false)}>
                  {t.options.listMakePublic}
                </button>
              {/if}
            {:else if keyCanChange(list.id)}
              <button class="btn" type="button" onclick={() => void makePrivate(list, true)}>
                {t.options.listMakePrivate}
              </button>
            {/if}
            <button
              class="btn"
              type="button"
              title={list.private ? t.options.listHidePrivateHint : undefined}
              onclick={() => void hide(list, true)}
            >
              {t.options.listHide}
            </button>
            {#if list.private && lists.length > 1}
              <button type="button" class="btn" onclick={() => void leave(list)}>
                {t.options.listLeave}
              </button>
            {/if}
          </div>
          <!-- What destroys stands apart, at the end. -->
          <div class="buttons destroy">
            <button
              type="button"
              class="btn btn-danger"
              disabled={lists.length <= 1}
              onclick={() => void remove(list)}
            >
              {t.options.listDelete}
            </button>
          </div>
          {#if list.private}
            <div class="key">
              <p>{t.options.listInviteHint}</p>
              <code>{inviteCode(list.id)}</code>
              <button
                class="btn"
                type="button"
                onclick={() => void navigator.clipboard.writeText(inviteCode(list.id))}
              >
                {t.options.listCopyKey}
              </button>
            </div>
          {/if}
          {#if keyShown?.listId === list.id}
            <!-- Takes the focus when the key is new: the button that asked for it is gone. -->
            <div
              class="key"
              role="group"
              aria-labelledby={keyShown.fresh ? `key-warning-${list.id}` : undefined}
              tabindex="-1"
              bind:this={keyPanel}
            >
              {#if keyShown.fresh}
                <p id="key-warning-{list.id}"><strong>{t.options.listKeyWriteDown}</strong></p>
              {/if}
              <code>{keyShown.code}</code>
              <button
                class="btn"
                type="button"
                onclick={() => void navigator.clipboard.writeText(keyShown?.code ?? '')}
              >
                {t.options.listCopyKey}
              </button>
            </div>
          {/if}
          {#if cleaned?.listId === list.id}
            <!-- In view, unlike the section's live region at its end, which says it too. -->
            <p class="message cleaned" class:error={cleaned.error} bind:this={cleanedLine}>
              {cleaned.text}
            </p>
          {/if}
        </li>
      {/if}
    {/each}
  </ul>
  {#if cleanupGone}
    <p class="hint cleanup-waiting" data-no-search>{cleanupGone}</p>
  {/if}
  {#each incoming as join (join.id)}
    <div class="question" role="group" aria-live="polite" data-no-search>
      <p>{t.options.listJoinAsks(`${join.name} · ${join.browser}`, listLabel(join.listId))}</p>
      {#if join.code}
        <p>{t.options.listJoinCompare} <code class="compare">{join.code}</code></p>
      {:else if join.offered}
        <p>{t.options.listJoinWaitCode}</p>
      {/if}
      <div class="buttons">
        {#if join.code}
          <button
            class="btn"
            type="button"
            onclick={() => void joinStep('lists-join-approve', join.id)}
          >
            {t.options.listJoinApprove}
          </button>
        {:else if !join.offered}
          <button
            class="btn"
            type="button"
            onclick={() => void joinStep('lists-join-check', join.id)}
          >
            {t.options.listJoinCheck}
          </button>
        {/if}
        <button
          class="btn"
          type="button"
          onclick={() => void joinStep('lists-join-reject', join.id)}
        >
          {t.options.listJoinReject}
        </button>
      </div>
    </div>
  {/each}
  {#if privateTargets.length > 0}
    <label class="field">
      {t.options.listDefaultPrivate}
      <select
        data-no-search
        value={privateTargets.some((l) => l.id === defaultPrivate) ? defaultPrivate : 'private'}
        onchange={(event) => {
          const value = event.currentTarget.value;
          // One of the lists offered, or the private windows.
          const chosen = privateTargets.find((l) => l.id === value)?.id ?? PRIVATE_LIST;
          void defaultPrivateListSetting.setValue(chosen);
        }}
      >
        <option value="private">{t.options.listDefaultPrivateNone}</option>
        {#each privateTargets as list (list.id)}
          <option value={list.id}>{label(list)}</option>
        {/each}
      </select>
    </label>
  {/if}
  {#if tucked.length > 0}
    <details class="tucked">
      <summary>{t.options.listsHidden(tucked.length)}</summary>
      <ul class="lists" data-no-search>
        {#each tucked as list (list.id)}
          <li>
            <strong>
              {label(list)}{#if list.private}<span class="lock">&nbsp;🔒</span>{/if}
            </strong>
            <button class="btn" type="button" onclick={() => void hide(list, false)}>
              {t.options.listUnhide}
            </button>
            <button
              type="button"
              class="btn btn-danger"
              disabled={lists.length <= 1}
              onclick={() => void remove(list)}
            >
              {t.options.listDelete}
            </button>
          </li>
        {/each}
      </ul>
    </details>
  {/if}
  <p class="hint">{t.options.listsHint}</p>
  {#if asking}
    <div class="question" role="group" aria-live="polite" data-no-search>
      <p>{t.options.listOpenQuestion(label(asking.list), asking.open)}</p>
      <div class="buttons">
        <button class="btn" type="button" onclick={() => void answer(true)}>
          {t.options.listCloseOpen}
        </button>
        {#if asking.list.private || asking.list.openPrivately}
          <!-- A private list's windows never go into a normal list. -->
          <button class="btn" type="button" onclick={() => (asking = undefined)}>
            {t.common.cancel}
          </button>
        {:else}
          <button class="btn" type="button" onclick={() => void answer(false)}>
            {t.options.listKeepOpen(
              label(
                lists.find((l) => l.id === defaultList && l.id !== asking?.list.id) ??
                  lists.find((l) => l.id !== asking?.list.id && statusOf(l.id) === 'active') ??
                  lists[0]!,
              ),
            )}
          </button>
        {/if}
      </div>
    </div>
  {/if}
  <label class="field">
    {t.options.listNew}
    <input type="text" placeholder={t.options.listNewPlaceholder} bind:value={newName} />
  </label>
  <label>
    <input type="checkbox" class="pick" bind:checked={takeOpen} />
    {t.options.listTakeOpen}
  </label>
  <div class="buttons">
    <button class="btn" type="button" disabled={!newName.trim()} onclick={() => void create()}>
      {t.options.listCreate}
    </button>
  </div>
  <label class="field">
    {t.options.listEnterKey}
    <input type="text" placeholder="TBL-… / TBK-…" bind:value={enteredKey} />
  </label>
  <p class="hint">{t.options.listEnterKeyHint}</p>
  <div class="buttons">
    <button class="btn" type="button" disabled={!enteredKey.trim()} onclick={() => void enterKey()}>
      {t.options.listEnterKeyButton}
    </button>
  </div>
  <!-- This device's own request to join, right where it was made. -->
  {#each outgoing as join (join.id)}
    <div class="question" data-no-search>
      <p class:message={join.failed !== undefined} class:error={join.failed !== undefined}>
        {#if join.failed}
          {explainError(join.failed)}
        {:else if join.code}
          {t.options.listJoinOwnCode(join.from ?? '')} <code class="compare">{join.code}</code>
        {:else}
          {t.options.listJoinWaiting}
        {/if}
      </p>
      {#if join.code && !join.failed}
        <p class="hint">
          {join.confirmed ? t.options.listJoinConfirmed : t.options.listJoinConfirmHint}
        </p>
      {/if}
      <div class="buttons">
        <button
          class="btn"
          type="button"
          onclick={() => void joinStep('lists-join-cancel', join.id)}
        >
          {t.options.listJoinCancel}
        </button>
        {#if join.code && !join.confirmed && !join.failed}
          <button
            class="btn btn-primary"
            type="button"
            onclick={() => void joinStep('lists-join-confirm', join.id)}
          >
            {t.options.listJoinConfirm}
          </button>
        {/if}
      </div>
    </div>
  {/each}
  <!-- Always there, so that screen readers hear it when it is filled. -->
  <p class="message" class:error={message?.error} role="status">{message?.text ?? ''}</p>
</Section>

<LeaveDialog
  bind:this={leaveDialog}
  loadKey={(listId) => ask<string>({ type: 'lists-key', listId })}
/>

<style>
  .intro {
    margin: 0 0 0.6rem;
  }

  .lists {
    margin: 0 0 0.4rem;
    padding: 0;
    list-style: none;
  }

  .lists li {
    display: flex;
    gap: 0.5rem;
    align-items: center;
    padding: 0.3rem 0;
    border-bottom: 1px solid var(--border);
  }

  /* A list's name on one line, cut with "…"; not other text in the lists (the key's warning). */
  .lists .name strong,
  .tucked li > strong {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /* Name, how it is loaded, "More …": the name keeps its room also at 200 %. */
  .lists li.row {
    flex-wrap: wrap;
  }

  .lists li.row .name {
    display: flex;
    flex: 1 1 8rem;
    flex-direction: column;
    min-width: 0;
  }

  /* Lists that arrived later: quiet, the way an intro reads, with its one button. */
  .arrived {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
    align-items: center;
    margin: 0 0 0.6rem;
  }

  .arrived span {
    flex: 1 1 16rem;
  }

  .new-here {
    color: var(--accent-text);
    font-size: 0.85em;
  }

  .used-by {
    overflow: hidden;
    color: var(--text-muted);
    font-size: 0.85em;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .archive {
    margin: var(--space-2) 0;
    padding: var(--space-2) var(--space-3);
    border: 1px solid var(--border);
    border-radius: var(--radius-m);
  }

  .archive label {
    display: block;
    margin: var(--space-1) 0;
  }

  .archive input[type='number'] {
    width: 5rem;
  }

  .destroy {
    margin-top: var(--space-3);
    padding-top: var(--space-2);
    border-top: 1px dashed var(--border);
  }

  .default {
    display: contents;
  }

  .lists li.open {
    border-bottom: 0;
  }

  .lists li.panel {
    display: block;
    padding: 0 0 0.6rem 1.6rem;
  }

  .panel .hint {
    margin: 0;
  }

  /* Brought into view after "Make private" with some room below, not flush with the edge. */
  .key,
  .cleaned {
    scroll-margin-block: var(--space-3);
  }

  .key {
    margin-top: 0.5rem;
    padding: 0.5rem 0.6rem;
    border: 1px solid var(--border);
    border-radius: 6px;
    background: var(--bg-raised);
  }

  .key p {
    margin: 0 0 0.4rem;
  }

  .key code {
    display: block;
    margin-bottom: 0.4rem;
    font-size: 0.95em;
    word-break: break-all;
    user-select: all;
  }

  .compare {
    font-size: 1.15em;
    font-weight: 600;
    letter-spacing: 0.05em;
  }

  .open-privately {
    display: flex;
    gap: 0.4rem;
    align-items: flex-start;
    margin: 0.4rem 0;
  }

  .tucked {
    margin: 0.3rem 0 0.6rem;
  }

  .tucked summary {
    cursor: pointer;
  }

  .question {
    margin: 0.5rem 0;
    padding: 0.6rem 0.75rem;
    border: 1px solid var(--border);
    border-radius: 6px;
    background: var(--bg-raised);
  }

  .question p {
    margin: 0 0 0.5rem;
  }

  .buttons {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    margin-top: 0.5rem;
  }

  .message.error {
    color: var(--danger, #c0392b);
  }

  .cleaned {
    margin: 0.5rem 0 0;
  }
</style>
