<script lang="ts">
  import { t } from '@/lib/i18n';
  import { countWindowsAndTabs, readSavedNodes } from '@/lib/storage/read';
  import { confirmAction } from '@/lib/ui/ask.svelte';
  import { exportAll } from './export-all.svelte';

  /** What "start over" reports after deleting. */
  let clearStatus = $state<string | undefined>();

  /** Deletes all windows and tabs after asking; the tree window can undo it. */
  async function clearAll() {
    const { windows, tabs } = countWindowsAndTabs(await readSavedNodes());
    const ok = await confirmAction({
      title: t.options.confirmClearTitle,
      text: t.options.confirmClear(windows, tabs),
      action: t.options.confirmClearAction,
      danger: true,
    });
    if (!ok) return;
    clearStatus = t.options.deleting;
    await browser.runtime.sendMessage({ type: 'clear-all' });
    clearStatus = t.options.deleted;
  }
</script>

<p class="intro">{t.options.startOverIntro}</p>
<div class="danger-actions">
  <button class="btn" type="button" onclick={exportAll}>{t.options.exportFirst}</button>
  <button type="button" class="btn btn-danger" onclick={clearAll}>
    {t.options.deleteAll}
  </button>
</div>
<!-- Always there, so that screen readers hear it when it is filled. -->
<p class="hint status" role="status">{clearStatus ?? ''}</p>

<style>
  .intro {
    margin: 0 0 0.6rem;
  }

  .danger-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.6rem;
  }

  .status {
    margin: 0.6rem 0 0;
  }
</style>
