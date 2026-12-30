<script lang="ts">
  import { explainError } from '@/lib/errors';
  import { t } from '@/lib/i18n';
  import type { SettingsAnswer } from '@/lib/messages';
  import { listsSetting, serverSetting, syncSetting } from '@/lib/settings';
  import { countWindowsAndTabs, readSavedNodes } from '@/lib/storage/read';
  import { sharesLists } from '@/lib/sync/sync-state';
  import { listsHeld } from '@/lib/tree/lists-held';
  import { confirmAction } from '@/lib/ui/ask.svelte';
  import { exportAll } from './export-all.svelte';

  /** What "start over" reports after deleting, or why nothing was deleted. */
  let clearStatus = $state<{ text: string; error?: boolean } | undefined>();
  let busy = $state(false);

  /** How long to wait for the background before saying that it does not answer. */
  const ANSWER_MS = 60_000;

  /** Asks the background to delete; no answer (stopped, stuck) says so. */
  async function askToClear(): Promise<SettingsAnswer<null>> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<undefined>((resolve) => {
      timer = setTimeout(() => resolve(undefined), ANSWER_MS);
    });
    // ignore: no background there counts as no answer, said right below.
    const asked = browser.runtime.sendMessage({ type: 'clear-all' }).catch(() => undefined);
    const reply = (await Promise.race([asked, late])) as SettingsAnswer<null> | undefined;
    clearTimeout(timer);
    return reply ?? { ok: false, error: t.options.clearNoAnswer };
  }

  /** Deletes all windows and tabs after asking; the tree window can undo it. */
  async function clearAll() {
    clearStatus = undefined;
    try {
      const nodes = await readSavedNodes();
      const { windows, tabs } = countWindowsAndTabs(nodes);
      const shared = sharesLists(await syncSetting.getValue(), await serverSetting.getValue());
      const ok = await confirmAction({
        title: t.options.confirmClearTitle,
        text: t.options.confirmClear(
          windows,
          tabs,
          shared ? listsHeld(nodes, await listsSetting.getValue()) : [],
        ),
        action: t.options.confirmClearAction,
        danger: true,
      });
      if (!ok) return;
      busy = true;
      clearStatus = { text: t.options.deleting };
      const answer = await askToClear();
      clearStatus = answer.ok ? { text: t.options.deleted } : { text: answer.error, error: true };
    } catch (error) {
      clearStatus = { text: explainError(error), error: true };
    } finally {
      busy = false;
    }
  }
</script>

<p class="intro">{t.options.startOverIntro}</p>
<div class="danger-actions">
  <button class="btn" type="button" onclick={exportAll}>{t.options.exportFirst}</button>
  <button type="button" class="btn btn-danger" disabled={busy} onclick={clearAll}>
    {t.options.deleteAll}
  </button>
</div>
<!-- Always there, so that screen readers hear it when it is filled. -->
<p class={['hint status', { error: clearStatus?.error }]} role="status">
  {clearStatus?.text ?? ''}
</p>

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

  .error {
    color: var(--danger);
  }
</style>
