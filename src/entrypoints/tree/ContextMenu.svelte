<script lang="ts">
  import { tick } from 'svelte';
  import { browserFeatures, isFirefox } from '@/lib/platform';
  import { composing } from '@/lib/ui/composing';
  import { menuItems, menuKeys, scrolledSince, type ScrollSpot } from '@/lib/ui/menu-keys';
  import { placeMenu } from '@/lib/ui/menu-place';
  import { t } from '@/lib/i18n';
  import { menuFor, menuSelection, type Choosing, type MenuItem } from './context-menu-items';
  import type { TreeClient } from './tree-client.svelte';

  let { client }: { client: TreeClient } = $props();

  /**
   * Whether private windows can be opened: with the right to them; Chrome opens
   * them without it, too (unseen by Tab-Bat), Firefox does not.
   */
  let privateAllowed = $state(true);
  void browser.extension
    .isAllowedIncognitoAccess()
    .then((allowed) => (privateAllowed = allowed || !isFirefox))
    // ignore: unknown: the entries for private windows stay offered.
    .catch(() => undefined);

  /** Chrome's split view; Firefox and some Chromium browsers have none. */
  const canSplit = browserFeatures(browser).splitView;

  let menu = $state<HTMLElement>();
  const target = $derived(client.contextMenu);
  /** A list of choices instead of the entries: windows to merge into, colours … */
  let choosing = $state<Choosing>();

  /** The label of the entry that opened the list of choices: "‹ Back" (or ←) returns to it. */
  let openedFrom: string | undefined;

  $effect(() => {
    void client.contextMenu;
    choosing = undefined;
    openedFrom = undefined;
  });

  /** The selected nodes the menu acts on, if the menu belongs to a selection of several. */
  const selection = $derived(target ? menuSelection(client, target.nodeId) : []);

  /** What the menu offers (built in context-menu-items.ts). */
  const groups = $derived(
    target
      ? menuFor(client, target, {
          choosing,
          choose: (next) => (choosing = next),
          privateAllowed,
          canSplit,
        })
      : [],
  );

  /** The groups that have something in them. */
  const shown = $derived(groups.filter((group) => group.length > 0));

  /**
   * The menu's size as laid out, measured again whenever it changes: a list of choices
   * (tab by tab, colours …) is wider or taller than the entries it replaces.
   */
  let size = $state<{ width: number; height: number }>();
  let viewWidth = $state(window.innerWidth);
  let viewHeight = $state(window.innerHeight);

  function measure(element: HTMLElement) {
    const observer = new ResizeObserver(() => {
      const { width, height } = element.getBoundingClientRect();
      size = { width, height };
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
      size = undefined;
    };
  }

  /** Towards the side with room, inside the window (see menu-place.ts). */
  const position = $derived.by(() => {
    if (!target || !size) return { left: target?.x ?? 0, top: target?.y ?? 0 };
    return placeMenu({ x: target.x, y: target.y, ...size, viewWidth, viewHeight });
  });

  function close() {
    client.contextMenu = undefined;
  }

  /** For the hints under greyed entries. */
  const uid = $props.id();

  function choose(item: MenuItem) {
    // Greyed: reachable by the keys, so that its reason is read, but it does nothing.
    if (item.disabled) return;
    if (!item.stay) close();
    const before = choosing;
    item.run();
    if (item.stay && choosing !== before) void focusAfterSwitch(before, item.label);
  }

  /**
   * The menu changed to a list of choices or back: the entry that had the focus is gone, so
   * the focus goes on purpose to the first choice, or back to the entry that opened the list.
   */
  async function focusAfterSwitch(before: Choosing, label: string) {
    if (before === undefined) openedFrom = label;
    await tick();
    if (!menu) return;
    const items = menuItems(menu);
    const at = choosing === undefined ? shown.flat().findIndex((i) => i.label === openedFrom) : -1;
    (items[at] ?? items[0])?.focus();
    if (choosing === undefined) openedFrom = undefined;
  }

  /** ← in a list of choices does what "‹ Back" does. */
  function onMenuKeydown(event: KeyboardEvent) {
    if (event.key !== 'ArrowLeft' || choosing === undefined || composing(event)) return;
    const back = shown.flat().find((i) => i.label === t.contextMenu.back);
    if (!back) return;
    event.preventDefault();
    event.stopPropagation();
    choose(back);
  }

  function onWindowPointerDown(event: PointerEvent) {
    if (target && !menu?.contains(event.target as Node)) close();
  }

  /**
   * Where the page stood when the menu opened. The scroll event of scrolling just before
   * the right-click (the row brought into view) can come after the menu opened; it does
   * not close the menu, only scrolling after it opened does.
   */
  let openedAt: ScrollSpot | undefined;
  $effect.pre(() => {
    openedAt = target ? { x: window.scrollX, y: window.scrollY } : undefined;
  });

  function onWindowScroll() {
    if (target && scrolledSince(openedAt, { x: window.scrollX, y: window.scrollY })) close();
  }

  function onWindowKeydown(event: KeyboardEvent) {
    if (target && event.key === 'Escape' && !composing(event)) close();
  }

  /**
   * The focus went to something else on the page (Ctrl+F to the search, Tab): the menu
   * closes, so that it does not stay open over what has the keys now. An entry that goes
   * away inside the menu (going to a list of choices) moves the focus nowhere: the menu stays,
   * and focusAfterSwitch puts the focus on an entry again.
   */
  function onFocusOut(event: FocusEvent) {
    const to = event.relatedTarget;
    if (to instanceof Node && !menu?.contains(to)) close();
  }

  function focusFirst(element: HTMLElement) {
    element.querySelector('button')?.focus();
  }
</script>

<svelte:window
  onpointerdown={onWindowPointerDown}
  onkeydown={onWindowKeydown}
  onblur={close}
  onscroll={onWindowScroll}
  bind:innerWidth={viewWidth}
  bind:innerHeight={viewHeight}
/>

{#if target && shown.length > 0}
  <div
    bind:this={menu}
    class="context-menu"
    role="menu"
    style:left="{position.left}px"
    style:top="{position.top}px"
    use:menuKeys={{ onClose: close, focusFirst: false }}
    onfocusout={onFocusOut}
    onkeydown={onMenuKeydown}
    {@attach focusFirst}
    {@attach measure}
  >
    {#if choosing === 'merge'}
      <div class="heading">{t.contextMenu.mergeWithHeading}</div>
    {:else if choosing === 'color'}
      <div class="heading">{t.contextMenu.colorHeading}</div>
    {:else if choosing === 'insert'}
      <div class="heading">{t.contextMenu.insertHeading}</div>
    {:else if choosing === 'move'}
      <div class="heading">{t.contextMenu.moveHeading}</div>
    {:else if choosing === 'copyTo'}
      <div class="heading">{t.contextMenu.copyToListHeading}</div>
    {:else if choosing === 'moveAll'}
      <div class="heading">{t.contextMenu.moveAllHeading}</div>
    {:else if choosing === 'copyAll'}
      <div class="heading">{t.contextMenu.copyAllHeading}</div>
    {:else if choosing === 'sort'}
      <div class="heading">{t.contextMenu.sortHeading}</div>
    {:else if choosing === 'tabByTab'}
      <div class="heading">{t.contextMenu.tabByTabHeading}</div>
    {:else if selection.length > 0}
      <div class="heading">{t.contextMenu.selectedCount(selection.length)}</div>
    {/if}
    <!-- Keyed by the list shown too: an entry of a list of choices never inherits the focus
         of the menu's entry that stood at its place. -->
    {#each shown as group, groupIndex (`${choosing}:${groupIndex}`)}
      {#if groupIndex > 0}<hr />{/if}
      {#each group as item, index (`${choosing}:${groupIndex}:${index}`)}
        {@const hintId = item.hint ? `${uid}-hint-${groupIndex}-${index}` : undefined}
        <!-- A greyed entry is aria-disabled, not disabled: the keys reach it and a screen reader
             reads its reason (the hint, also shown under the label for touch and keys). -->
        <button
          type="button"
          role="menuitem"
          class:danger={item.danger}
          aria-disabled={item.disabled ? 'true' : undefined}
          aria-describedby={hintId}
          onclick={() => choose(item)}
        >
          <span class="label">
            {#if item.color}<span class="swatch" style:background="var(--color-{item.color})"
              ></span>{/if}{item.label}
            {#if item.hint}
              <!-- Hidden from the name; read as the entry's description. -->
              <span class="hint" id={hintId} aria-hidden="true">{item.hint}</span>
            {/if}
          </span>
          {#if item.key}<kbd>{item.key}</kbd>{/if}
        </button>
      {/each}
    {/each}
  </div>
{/if}

<style>
  .context-menu {
    animation: tab-bat-appear var(--motion) ease-out;
    position: fixed;
    z-index: 10;
    display: flex;
    flex-direction: column;
    /* As wide as its longest entry, independent of where it stands; a longer one wraps. */
    width: max-content;
    min-width: min(12rem, calc(100vw - 8px));
    max-width: min(22rem, calc(100vw - 8px));
    /* Every entry reachable, also in a low window or at 200 %. */
    max-height: calc(100vh - 8px);
    overflow-y: auto;
    padding: 0.25rem;
    border: 1px solid var(--border);
    border-radius: 6px;
    background: var(--bg-raised);
    box-shadow: 0 4px 16px rgb(0 0 0 / 25%);
  }

  button {
    display: flex;
    align-items: baseline;
    gap: 1.5rem;
    padding: 0.35rem 0.6rem;
    border: 0;
    border-radius: 4px;
    background: none;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  /* A long entry wraps instead of being cut off (a narrow side panel, longer languages). */
  .label {
    flex: 1;
    min-width: 0;
    overflow-wrap: anywhere;
  }

  /* The key that does the same: on the right, quiet. */
  kbd {
    flex: none;
    color: var(--text-muted);
    font: inherit;
    font-size: 0.85em;
  }

  /* Greyed, but readable: its reason is said under it. */
  button[aria-disabled='true'] {
    color: var(--text-muted);
    cursor: default;
  }

  .hint {
    display: block;
    color: var(--text-muted);
    font-size: 0.85em;
  }

  button:hover:not([aria-disabled='true']) {
    background: var(--row-hover);
  }

  /* The keyboard focus is clearly not just the mouse. */
  button:focus-visible {
    background: var(--row-hover);
    outline: 2px solid var(--focus-ring);
    outline-offset: -2px;
  }

  .danger {
    color: var(--danger);
  }

  hr {
    width: 100%;
    margin: 0.25rem 0;
    border: 0;
    border-top: 1px solid var(--border);
  }

  .swatch {
    display: inline-block;
    width: 0.7rem;
    height: 0.7rem;
    margin-right: 0.5rem;
    border-radius: 50%;
    vertical-align: -0.05rem;
  }

  .heading {
    padding: 0.25rem 0.6rem;
    color: var(--text-muted);
    font-size: 0.85em;
  }
</style>
