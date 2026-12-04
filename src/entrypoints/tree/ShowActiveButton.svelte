<script lang="ts">
  /**
   * The toolbar button "Show the active tab in the tree". A plain click shows the active tab
   * once; Shift+click, Shift+Enter and Shift+Space switch "Follow the active tab" on or off,
   * like the entry in the ⋯ menu. A plain button, not a toggle: its plain activation does not
   * switch anything. Its name says while the tree follows, and a switch is said in a status.
   */
  import { t } from '@/lib/i18n';
  import Icon from './Icon.svelte';
  import type { TreeClient } from './tree-client.svelte';

  let { client }: { client: TreeClient } = $props();

  /** What the last switch here did, for screen readers; empty until one. */
  let said = $state('');

  function toggleFollow(): void {
    const on = !client.followActive;
    client.setFollowActive(on);
    said = on ? t.tree.followTitle : t.tree.followOff;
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

<!-- Before the button, so that the toolbar's ".tool + .tool" spacing stays as it is. -->
<span class="sr-only" role="status">{said}</span>
<button
  type="button"
  class="tool"
  class:following={client.followActive}
  title={t.tree.showActiveTitle}
  aria-label={client.followActive ? t.tree.showActiveFollowing : t.tree.showActive}
  aria-keyshortcuts="Shift+Enter Shift+Space"
  {onclick}
  {onkeydown}
  {onkeyup}
  {onmousedown}
>
  <Icon name="locate" />
</button>

<style>
  /* Following: the accent color, and a bar under the icon so that color is not the only sign
     (more specific than the toolbar's own look for its buttons). */
  :global(.search) .tool.following {
    border-color: var(--accent);
    box-shadow: inset 0 -2px 0 var(--accent);
    color: var(--accent);
  }
</style>
