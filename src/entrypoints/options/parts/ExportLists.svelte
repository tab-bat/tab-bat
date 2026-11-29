<script lang="ts">
  import { t } from '@/lib/i18n';
  import { exportAll, exportState } from './export-all.svelte';

  /** All lists as a file, with what went wrong or was left out below the button. */
</script>

<div class="buttons">
  <button type="button" class="btn" onclick={exportAll}>{t.options.exportNow}</button>
</div>
{#if exportState.failed}
  <p class="message error">{t.dialogs.exportFailed}</p>
{:else if exportState.leftOut > 0}
  <p class="message" role="status">{t.dialogs.exportLeftOut(exportState.leftOut)}</p>
{/if}

<style>
  .buttons {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    margin-top: 0.75rem;
  }
</style>
