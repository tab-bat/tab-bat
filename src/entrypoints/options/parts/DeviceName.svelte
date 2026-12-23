<script lang="ts">
  import SettingMark from '../marks/SettingMark.svelte';
  import { t } from '@/lib/i18n';
  import { syncSetting } from '@/lib/settings';
  import { defaultMachineName } from '@/lib/sync/machine-label';
  import { follow } from '../follow';

  /** This device's name as the others see it; the label can differ per page. */
  let { label = t.options.syncMachine }: { label?: string } = $props();

  let machineName = $state('');
  void syncSetting.getValue().then((value) => (machineName = value.machineName));
  follow(syncSetting, (value) => (machineName = value.machineName));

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
</script>

<label class="field">
  <span>{label}<SettingMark keys={['sync']} /></span>
  <input
    type="text"
    placeholder={t.options.syncMachinePlaceholder(defaultName)}
    value={machineName}
    onchange={(event) => void rename(event.currentTarget.value)}
  />
  <span class="hint">{t.options.syncMachineHint}</span>
</label>
