<script lang="ts">
  /**
   * The toolbar button "Show the active tab in the tree". A plain click shows the active tab
   * once; Shift+click, Shift+Enter and Shift+Space switch "Follow the active tab" on or off,
   * like the entry in the ⋯ menu. Pressed (and blue) while the tree follows.
   */
  import { t } from '@/lib/i18n';
  import Icon from './Icon.svelte';
  import type { TreeClient } from './tree-client.svelte';

  let { client }: { client: TreeClient } = $props();

  function toggleFollow(): void {
    client.setFollowActive(!client.followActive);
  }

  function onclick(event: MouseEvent): void {
    if (event.shiftKey) toggleFollow();
    else client.showActive();
  }

  /** Whether a key on the focused button is Shift+Enter or Shift+Space. */
  function shiftActivates(event: KeyboardEvent): boolean {
    return event.shiftKey && (event.key === 'Enter' || event.key === ' ');
  }

  function onkeydown(event: KeyboardEvent): void {
    if (!shiftActivates(event)) return;
    // Handled here, so that the browser's own click for the key does not come too; a held
    // key switches once.
    event.preventDefault();
    if (!event.repeat) toggleFollow();
  }

  function onkeyup(event: KeyboardEvent): void {
    // Space clicks a button on release; that click is the one already handled on keydown.
    if (shiftActivates(event)) event.preventDefault();
  }

  function onmousedown(event: MouseEvent): void {
    // Shift+mousedown would select the text between the last click and here.
    if (event.shiftKey) event.preventDefault();
  }
</script>

<button
  type="button"
  class="tool"
  title={t.tree.showActiveTitle}
  aria-label={t.tree.showActive}
  aria-pressed={client.followActive}
  {onclick}
  {onkeydown}
  {onkeyup}
  {onmousedown}
>
  <Icon name="locate" />
</button>
