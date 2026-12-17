<script lang="ts">
  import DefaultHint from '../marks/DefaultHint.svelte';
  import { t } from '@/lib/i18n';
  import { backupsKeptSetting, MAX_BACKUPS_KEPT, parseBackupsKept } from '@/lib/settings';
  import { save } from './save.svelte';
  import { follow } from '../follow';

  /** How many automatic backups this browser keeps. */
  let backupsKept = $state(backupsKeptSetting.fallback);
  void backupsKeptSetting.getValue().then((count) => (backupsKept = count));
  follow(backupsKeptSetting, (count) => (backupsKept = count));

  async function changeBackupsKept(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const count = parseBackupsKept(input.value);
    if (count === undefined) {
      input.value = String(backupsKept);
      return;
    }
    input.value = String(count);
    backupsKept = count;
    await save(backupsKeptSetting.setValue(count));
  }
</script>

<label class="field">
  {t.options.keepBackupsLabel}
  <input
    type="number"
    min="1"
    max={MAX_BACKUPS_KEPT}
    value={backupsKept}
    onchange={changeBackupsKept}
  />
  <DefaultHint setting="backupsKept" />
</label>
<p class="hint">{t.options.keepBackupsHint}</p>
