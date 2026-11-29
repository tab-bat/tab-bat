<script lang="ts">
  import { t } from '@/lib/i18n';
  import { browserFeatures } from '@/lib/platform';
  import { openSidePanel, type PanelApi } from '@/lib/side-panel';
  import Icon from '../tree/Icon.svelte';

  /**
   * The quick list's way into Tab-Bat: the current window shown in the Tab-Bat window, or
   * in the browser's side panel (Chrome) or sidebar (Firefox), which starts at its own
   * window. Without a window of its own (a popup window), both just open Tab-Bat. The panel
   * opens right in the click: the browser refuses it after anything awaited.
   */
  let {
    hasCurrent,
    windowId,
    onWindow,
    onDone,
    api = browser as unknown as PanelApi,
  }: {
    /** Whether the window the quick list belongs to is in the tree. */
    hasCurrent: boolean;
    /** The browser window the quick list belongs to; undefined while not known. */
    windowId: number | undefined;
    /** Shows it in the Tab-Bat window. */
    onWindow: () => void;
    /** After the side panel was asked to open: the quick list closes. */
    onDone: () => void;
    api?: PanelApi;
  } = $props();

  const panel = $derived(browserFeatures(api).panel);
</script>

{#if panel === 'none'}
  <button type="button" onclick={onWindow}>
    <Icon name="locate" />
    {hasCurrent ? t.quickList.showCurrent : t.quickList.openTree}
  </button>
{:else}
  <div role="group" aria-labelledby={hasCurrent ? 'show-in-lead' : undefined}>
    {#if hasCurrent}
      <span class="lead" id="show-in-lead">{t.quickList.showIn}</span>
    {/if}
    <button type="button" onclick={onWindow}>
      <Icon name="window" />
      {hasCurrent ? t.quickList.inWindow : t.quickList.openTree}
    </button>
    <button
      type="button"
      disabled={panel === 'side-panel' && windowId === undefined}
      onclick={() => {
        openSidePanel(windowId, { toggle: false }, api);
        onDone();
      }}
    >
      <Icon name="side-panel" />
      {#if panel === 'sidebar'}
        {hasCurrent ? t.quickList.inSidebar : t.quickList.openInSidebar}
      {:else}
        {hasCurrent ? t.quickList.inSidePanel : t.quickList.openInSidePanel}
      {/if}
    </button>
  </div>
{/if}

<style>
  div {
    display: flex;
    flex-direction: column;
  }

  .lead {
    padding: 0.4rem 0.75rem 0.1rem;
    color: var(--text-muted);
    font-size: 0.85em;
  }
</style>
