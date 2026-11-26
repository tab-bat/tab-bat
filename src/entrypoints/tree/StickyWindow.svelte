<script lang="ts">
  import { lastTabKeys, windowRowKeys } from '@/lib/tree-keys';
  import { t } from '@/lib/i18n';
  import { tabsOf, windowLabel } from '@/lib/tree/labels';
  import { WINDOW_HEAD_HEIGHT } from '@/lib/tree/scroll-position';
  import Icon from './Icon.svelte';
  import type { TreeClient } from './tree-client.svelte';

  /**
   * A small head over the list: while the row of an expanded window has scrolled out
   * of view above and its tabs are still in view, it names the window and leads back to its
   * row, or on to its active or last tab.
   */
  let { client, top }: { client: TreeClient; top: number } = $props();

  /** Its height; the window's tabs have to reach below it for the head to show. */
  const HEIGHT = WINDOW_HEAD_HEIGHT;

  let windowId = $state<string | undefined>();
  const node = $derived.by(() => {
    const found = windowId ? client.nodes.get(windowId) : undefined;
    return found?.type === 'window' ? found : undefined;
  });
  const open = $derived(node?.chromeWindowId !== null && node?.chromeWindowId !== undefined);

  let pending = false;
  function update() {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => {
      pending = false;
      windowId = findWindow();
    });
  }

  function findWindow(): string | undefined {
    const lists = document.querySelectorAll('main ul.tree.virtual');
    if (lists.length > 0) {
      // The main list and the archive: the one at the edge.
      const edge = top + HEIGHT;
      for (const list of lists) {
        const box = list.getBoundingClientRect();
        if (box.top < edge && box.bottom > edge) return findInVirtual(list);
      }
      return undefined;
    }
    for (const item of document.querySelectorAll<HTMLElement>('main li.window-item')) {
      const box = item.getBoundingClientRect();
      // In list order: once a window starts below the edge, so do all after it.
      if (box.top >= top) break;
      if (box.bottom <= top + HEIGHT) continue;
      const row = item.querySelector<HTMLElement>(':scope > .row');
      if (row && row.getBoundingClientRect().bottom <= top) return row.dataset.id;
    }
    return undefined;
  }

  /**
   * In the virtual tree (Settings → Labs) each row is an item of its own: the window of the
   * row just below the head, if that window's own row is above the edge (or not drawn,
   * which there means far above). Where a gap is at the edge, the rows for it are about to
   * be drawn: it looks again in the next frame, a few times at most.
   */
  let gapTries = 0;

  function findInVirtual(virtual: Element): string | undefined {
    const edge = top + HEIGHT;
    for (const item of virtual.querySelectorAll<HTMLElement>(':scope > li')) {
      const box = item.getBoundingClientRect();
      if (box.bottom <= edge) continue;
      if (box.top >= edge) return undefined;
      if (!item.classList.contains('flat')) {
        if (gapTries++ < 10) requestAnimationFrame(update);
        return windowId;
      }
      gapTries = 0;
      const id = item.dataset.window;
      if (id === undefined) return undefined;
      const windowRow = virtual.querySelector<HTMLElement>(
        `:scope > li.flat > .row[data-id="${CSS.escape(id)}"]`,
      );
      return !windowRow || windowRow.getBoundingClientRect().bottom <= top ? id : undefined;
    }
    return undefined;
  }

  // Also when the list changes without scrolling (expanding, collapsing, new tabs).
  $effect(() => {
    const main = document.querySelector('main');
    if (!main) return;
    const observer = new ResizeObserver(update);
    observer.observe(main);
    return () => observer.disconnect();
  });
  $effect(() => {
    void top;
    update();
  });

  // Rows reached by keys or a jump do not end up under the toolbar and this head.
  $effect(() => {
    document.documentElement.style.scrollPaddingTop = `${top + HEIGHT + 4}px`;
  });
</script>

<svelte:window onscroll={update} onresize={update} />

{#if node}
  <div class="sticky" style:top="{top}px" style:--height="{HEIGHT}px">
    <button
      type="button"
      class="back"
      title={t.tree.toWindowRow(windowRowKeys())}
      onclick={() => client.jumpInWindow('window', node.id)}
    >
      <Icon name="to-window" />
      <span class="label">{windowLabel(client.nodes, node, client.windowLabel)}</span>
      <span class="count">{t.common.tabs(tabsOf(client.nodes, node.id).length)}</span>
    </button>
    {#if open}
      <button
        type="button"
        class="jump"
        title={t.tree.toActiveTab}
        aria-label={t.tree.toActiveTab}
        onclick={() => client.jumpInWindow('active', node.id)}
      >
        <Icon name="to-active" />
      </button>
    {/if}
    <button
      type="button"
      class="jump"
      title={t.tree.toLastTab(lastTabKeys())}
      aria-label={t.tree.toLastTab(lastTabKeys())}
      onclick={() => client.jumpInWindow('last', node.id)}
    >
      <Icon name="to-last" />
    </button>
  </div>
{/if}

<style>
  /* Unlike a window row: smaller, muted, with a shadow, so it is not taken for one. */
  .sticky {
    animation: tab-bat-appear var(--motion) ease-out;
    position: fixed;
    right: 0;
    left: 0;
    z-index: 1;
    display: flex;
    align-items: center;
    gap: 0.25rem;
    height: var(--height);
    padding: 0 0.5rem;
    border-bottom: 1px solid var(--border);
    background: var(--bg-raised);
    box-shadow: 0 3px 6px rgb(0 0 0 / 15%);
    color: var(--text-muted);
    font-size: 0.85em;
  }

  button {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    min-width: 0;
    height: calc(var(--height) - 6px);
    padding: 0 0.4rem;
    border: 0;
    border-radius: 4px;
    background: none;
    color: inherit;
    font: inherit;
    cursor: pointer;
  }

  button:hover {
    background: var(--row-hover);
    color: var(--text);
  }

  .back {
    flex: 1;
    text-align: left;
  }

  .label {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .count {
    flex: none;
    opacity: 0.8;
  }

  .jump {
    flex: none;
  }
</style>
