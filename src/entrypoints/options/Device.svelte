<script lang="ts">
  import { explainError } from '@/lib/errors';
  import { confirmAction } from '@/lib/ui/ask.svelte';
  import { intlLocale, t } from '@/lib/i18n';
  import type { SettingsAnswer } from '@/lib/messages';
  import { agoText } from '@/lib/relative-time';
  import type { RoomMember } from '@/lib/shared/presence';
  import { listsSetting, syncSetting } from '@/lib/settings';
  import { defaultMachineName } from '@/lib/sync/machine-label';
  import type { ListInfo } from '@/lib/tree/lists';
  import Section from './Section.svelte';

  /**
   * This device: its name as the others see it, and the devices that use the same
   * storage, whichever storage that is.
   */
  let machineName = $state('');
  void syncSetting.getValue().then((value) => (machineName = value.machineName));
  syncSetting.watch((value) => (machineName = value.machineName));

  /** What an empty name stands for: the operating system. */
  let defaultName = $state('');
  void browser.runtime
    .getPlatformInfo()
    .then((info) => (defaultName = defaultMachineName(info.os, '')))
    // ignore: unknown system: the default name stays empty.
    .catch(() => undefined);

  async function rename(name: string) {
    await syncSetting.setValue({ ...(await syncSetting.getValue()), machineName: name.trim() });
  }

  let lists = $state<ListInfo[]>([]);
  void listsSetting.getValue().then((value) => (lists = value));
  listsSetting.watch((value) => (lists = value));
  const label = (list: ListInfo) => list.name || t.options.listMain;

  let message = $state<string | undefined>();
  async function ask<T>(request: object): Promise<T> {
    const reply = (await browser.runtime.sendMessage(request)) as SettingsAnswer<T> | undefined;
    if (!reply) throw new Error(t.options.syncNotRunning);
    if (!reply.ok) throw new Error(reply.error);
    return reply.value;
  }

  // Devices using the places: those not seen for long are offered for removal.
  const STALE_MS = 30 * 24 * 60 * 60 * 1000;
  let devices = $state<RoomMember[]>([]);
  /** The time the list is shown for, so that "last seen" moves on. */
  let now = $state(Date.now());
  async function loadDevices() {
    // ignore: the background does not answer: no devices are shown; shown again on the next change.
    devices = await ask<RoomMember[]>({ type: 'devices' }).catch(() => []);
    now = Date.now();
  }
  void loadDevices();
  const timer = setInterval(() => void loadDevices(), 10_000);
  $effect(() => () => clearInterval(timer));
  const stale = (device: RoomMember) => !device.self && now - device.seenAt > STALE_MS;
  const ago = (at: number) => agoText(at, now, intlLocale());
  const listNames = (ids: string[] | undefined) =>
    (ids ?? [])
      .map((id) => lists.find((l) => l.id === id))
      .filter(Boolean)
      .map((l) => label(l!));

  /** The storages a device's note is in, as the sync settings call them. */
  const placeNames = (device: RoomMember) =>
    (device.places ?? [])
      .map((place) =>
        place === 'local'
          ? t.options.syncLocalShort
          : place === 'server'
            ? t.options.server
            : place === 'webdav'
              ? 'WebDAV'
              : place,
      )
      .join(', ');

  async function removeDevice(device: RoomMember) {
    const name = `${device.name} · ${device.browser}`;
    const yes = await confirmAction({
      title: t.options.deviceRemoveTitle(name),
      text: t.options.deviceRemoveConfirm(name),
      action: t.options.deviceRemoveAction,
      danger: true,
    });
    if (!yes) return;
    try {
      await ask({ type: 'devices-remove', id: device.member });
      await loadDevices();
    } catch (error) {
      message = explainError(error);
    }
  }
</script>

<Section id="device" title={t.options.deviceHeading}>
  <label class="field">
    {t.options.syncMachine}
    <input
      type="text"
      placeholder={t.options.syncMachinePlaceholder(defaultName)}
      value={machineName}
      onchange={(event) => void rename(event.currentTarget.value)}
    />
    <span class="hint">{t.options.syncMachineHint}</span>
  </label>
  {#if devices.length > 0}
    <ul class="devices">
      {#each devices as device (device.member)}
        <!-- Id and version on hovering, for looking into a sync problem. -->
        <li
          class:stale={stale(device)}
          title={`ID ${device.member.slice(0, 8)}${device.app ? ` · Tab-Bat ${device.app}` : ''}`}
        >
          <strong>{device.name} · {device.browser}</strong>
          <span class="hint">
            {device.self ? t.options.deviceThisOne : t.options.deviceSeen(ago(device.seenAt))}
            {listNames(device.lists).length > 0 ? ` · ${listNames(device.lists).join(', ')}` : ''}
            {placeNames(device) ? ` · ${t.options.devicePlaces(placeNames(device))}` : ''}
          </span>
          {#if !device.self}
            <button type="button" class="btn btn-danger" onclick={() => void removeDevice(device)}
              >{t.options.deviceRemove}</button
            >
          {/if}
        </li>
      {/each}
    </ul>
    <p class="hint">{t.options.devicesHint}</p>
  {:else}
    <p class="hint">{t.options.devicesNone}</p>
  {/if}
  {#if message}
    <p class="message error">{message}</p>
  {/if}
</Section>

<style>
  .devices {
    margin: 1rem 0 0.4rem;
    padding: 0;
    list-style: none;
  }

  .devices li {
    display: flex;
    gap: 0.5rem;
    align-items: center;
    padding: 0.3rem 0;
    border-bottom: 1px solid var(--border);
  }

  .devices strong {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .devices .hint {
    flex: none;
  }

  /* Not seen for a month: probably gone. */
  .devices li.stale {
    opacity: 0.55;
  }

  .message.error {
    color: var(--danger, #c0392b);
  }
</style>
