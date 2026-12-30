<script lang="ts">
  let {
    name,
  }: {
    name:
      | 'close'
      | 'delete'
      | 'rename'
      | 'chevron'
      | 'undo'
      | 'redo'
      | 'history'
      | 'window'
      | 'window-named'
      | 'window-x'
      | 'chev-left'
      | 'tab'
      | 'note'
      | 'locate'
      | 'close-all'
      | 'window-up'
      | 'window-down'
      | 'collapse-all'
      | 'hit-up'
      | 'hit-down'
      | 'search-filter'
      | 'search-context'
      | 'state-filter'
      | 'star'
      | 'star-filled'
      | 'quick-list'
      | 'one-by-one'
      | 'next'
      | 'reading-mark'
      | 'start'
      | 'with-window'
      | 'split'
      | 'pin'
      | 'unloaded'
      | 'container'
      | 'sound'
      | 'muted'
      | 'private'
      | 'elsewhere'
      | 'keep'
      | 'from-archive'
      | 'ghost'
      | 'sort'
      | 'to-active'
      | 'to-last'
      | 'to-window'
      | 'side-panel';
  } = $props();
</script>

<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
  {#if name === 'close'}
    <path d="M4 4l8 8M12 4l-8 8" />
  {:else if name === 'delete'}
    <path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.7 8.5h5.6l.7-8.5M7 7v4M9 7v4" />
  {:else if name === 'rename'}
    <path d="M10.5 3.5l2 2L6 12H4v-2zM9 5l2 2" />
  {:else if name === 'window-named'}
    <!-- A named window: the same window with a filled title bar. -->
    <rect x="2.5" y="3.5" width="11" height="2.5" class="filled" />
    <path d="M2.5 3.5h11v9h-11zM2.5 6h11" />
  {:else if name === 'window'}
    <path d="M2.5 3.5h11v9h-11zM2.5 6h11M4.5 4.75h.01M6 4.75h.01" />
  {:else if name === 'window-x'}
    <!-- A window with an X in it: closing the window, not what the button stands in. -->
    <path d="M1.75 2.5h12.5v11H1.75zM1.75 5.5h12.5M6 7.6l4 3.8M10 7.6l-4 3.8" />
  {:else if name === 'chev-left'}
    <path d="M10 4l-4 4 4 4" />
  {:else if name === 'tab'}
    <!-- A page with its tab standing up at the top left: a tab (unlike the window, whose
         title bar runs across). -->
    <path d="M2.5 3.5h11v9h-11zM7.5 3.5v3h6" />
  {:else if name === 'close-all'}
    <!-- Two windows, the front one with an ×: close them all. -->
    <path d="M5.5 5V2.5h8v7H11M2.5 5.5h8.5v8H2.5zM2.5 7.75h8.5M5 9.75l3.5 2.5M8.5 9.75L5 12.25" />
  {:else if name === 'locate'}
    <circle cx="8" cy="8" r="4.5" />
    <path d="M8 1.5v2.5M8 12v2.5M1.5 8h2.5M12 8h2.5" />
    <circle cx="8" cy="8" r="0.6" class="filled" />
  {:else if name === 'window-up'}
    <!-- An arrow up to a window: the previous open window. -->
    <path d="M3.5 2.5h9v4h-9zM8 14V9M5.5 11.5L8 9l2.5 2.5" />
  {:else if name === 'window-down'}
    <path d="M3.5 9.5h9v4h-9zM8 2v5M5.5 4.5L8 7l2.5-2.5" />
  {:else if name === 'collapse-all'}
    <!-- Lines with arrows pointing at them: fold everything together. -->
    <path d="M2.5 8h11M5.5 2.5L8 5l2.5-2.5M5.5 13.5L8 11l2.5 2.5" />
  {:else if name === 'hit-up'}
    <path d="M4 10l4-4 4 4" />
  {:else if name === 'hit-down'}
    <path d="M4 6l4 4 4-4" />
  {:else if name === 'search-filter'}
    <!-- A funnel: only the matches. -->
    <path d="M2.5 3h11L9.5 8.5V13l-3-1.5v-3z" />
  {:else if name === 'state-filter'}
    <!-- Lines getting shorter towards the middle: fewer entries. -->
    <path d="M2.5 4h11M4.5 8h7M6.5 12h3" />
  {:else if name === 'search-context'}
    <!-- Lines, one of them marked: the matches in the whole list. -->
    <path d="M2.5 3.5h11M2.5 12.5h11" />
    <rect x="2" y="6.25" width="12" height="3.5" rx="1" class="filled" />
  {:else if name === 'star' || name === 'star-filled'}
    <!-- A favourite: a filled star; an outline to mark one. -->
    <path
      d="M8 2l1.8 3.8 4.1.5-3 2.8.8 4.1L8 11.2l-3.7 2 .8-4.1-3-2.8 4.1-.5z"
      class:filled={name === 'star-filled'}
    />
  {:else if name === 'sort'}
    <!-- Lines getting shorter with an arrow: sort. -->
    <path d="M2.5 4h7M2.5 8h5M2.5 12h3M12.5 3.5v9M10.5 10.5l2 2 2-2" />
  {:else if name === 'to-active'}
    <!-- An arrow to a marked row: the active tab. -->
    <path d="M2.5 3v4.5h6M6.5 5.5l2 2-2 2" />
    <rect x="9.5" y="5.5" width="4" height="4" rx="1" class="filled" />
  {:else if name === 'to-last'}
    <!-- An arrow down to a line: the last tab. -->
    <path d="M8 2.5v8M5 7.5l3 3 3-3M3 13.5h10" />
  {:else if name === 'side-panel'}
    <!-- A window with a panel at its side. -->
    <path d="M2.5 3.5h11v9h-11zM9.5 3.5v9" />
  {:else if name === 'to-window'}
    <!-- An arrow up to a line: back to the window row. -->
    <path d="M8 13.5v-8M5 8.5l3-3 3 3M3 2.5h10" />
  {:else if name === 'keep'}
    <!-- An arrow down into a tray: keep as a saved window. -->
    <path d="M8 2.5v7M5 6.5l3 3 3-3M2.5 10.5v3h11v-3" />
  {:else if name === 'from-archive'}
    <!-- The other way round, an arrow up out of the tray: back from the archive. -->
    <path d="M8 9.5v-7M5 5.5l3-3 3 3M2.5 10.5v3h11v-3" />
  {:else if name === 'ghost'}
    <!-- A small ghost: a window brought from the archive that goes back when it closes. -->
    <path d="M3.5 13.5V7a4.5 4.5 0 019 0v6.5l-1.5-1.25-1.5 1.25-1.5-1.25-1.5 1.25-1.5-1.25z" />
    <path d="M6.5 7h.01M9.5 7h.01" />
  {:else if name === 'one-by-one'}
    <!-- One tab coming out of the window: it opens one by one only. The tab is as big as
         in "next", which often stands beside it. -->
    <path d="M7 4.5H2.5a1 1 0 00-1 1v8a1 1 0 001 1h8a1 1 0 001-1V11" />
    <rect x="8.5" y="1.5" width="6" height="7" rx="1" />
  {:else if name === 'private'}
    <!-- A hat and glasses, as browsers show private windows. -->
    <path d="M2 7.5h12M4 7.5l1.2-4h5.6l1.2 4" />
    <circle cx="5" cy="11" r="2" />
    <circle cx="11" cy="11" r="2" />
    <path d="M7 11h2" />
  {:else if name === 'start'}
    <!-- A power button: opens when the browser starts. -->
    <path d="M8 1.5v6M4.8 3.8a5.5 5.5 0 106.4 0" />
  {:else if name === 'with-window'}
    <!-- A window with one of its tabs marked: the tab opens with the window. -->
    <rect x="1.5" y="2.5" width="13" height="11" rx="1" />
    <path d="M5.5 5.5h5v5h-5z" class="filled" />
  {:else if name === 'next'}
    <!-- A tab, then an arrow to the next one: working through a window tab by tab. -->
    <rect x="1.5" y="4.5" width="6" height="7" rx="1" />
    <path d="M9.5 8h5M12 5.5l2.5 2.5-2.5 2.5" />
  {:else if name === 'reading-mark'}
    <!-- A bookmark ribbon: the reading mark of a window worked through tab by tab. -->
    <path d="M4.5 1.5h7v13L8 11.5l-3.5 3z" />
  {:else if name === 'split'}
    <!-- Two panes side by side: Chrome's split view. -->
    <rect x="1.5" y="3.5" width="13" height="9" rx="1" />
    <path d="M8 3.5v9" />
  {:else if name === 'container'}
    <!-- A box with a lid: the tab lives in a Firefox container (neutral, not its color). -->
    <rect x="1.5" y="3" width="13" height="3" rx="0.5" />
    <path d="M2.5 6v6.5a1 1 0 001 1h9a1 1 0 001-1V6M6.5 8.5h3" />
  {:else if name === 'unloaded'}
    <!-- A crescent moon: the tab sleeps (unloaded) and loads when it comes to the front. -->
    <path d="M10.5 2.5a5.5 5.5 0 103 9.5 4.5 4.5 0 01-3-9.5z" />
  {:else if name === 'pin'}
    <!-- A pushpin: the tab is pinned in the browser. -->
    <path d="M6 2.5h4M6.75 2.5v4L4.5 9h7L9.25 6.5v-4M8 9v4.5" />
  {:else if name === 'sound' || name === 'muted'}
    <!-- A loudspeaker, filled with waves while it plays, crossed out when muted. -->
    <path d="M2.5 6.5h2.5l3-2.5v8l-3-2.5H2.5z" class:filled={name === 'sound'} />
    {#if name === 'sound'}
      <path d="M10.5 6a2.5 2.5 0 010 4M12 4.5a4.5 4.5 0 010 7" />
    {:else}
      <path d="M10.5 6l3.5 4M14 6l-3.5 4" />
    {/if}
  {:else if name === 'elsewhere'}
    <!-- Two screens: the window is open on another computer of the room as well. -->
    <rect x="1.5" y="3.5" width="8" height="6" rx="1" />
    <rect x="6.5" y="6.5" width="8" height="6" rx="1" />
  {:else if name === 'quick-list'}
    <!-- A short list with a star: the open windows and the favourites. -->
    <path d="M2.5 4h6M2.5 8h6M2.5 12h6" />
    <path d="M12 6.2l.9 1.9 2 .2-1.5 1.4.4 2-1.8-1-1.8 1 .4-2-1.5-1.4 2-.2z" class="filled" />
  {:else if name === 'note'}
    <path d="M3.5 2.5h9v7l-3 4h-6zM12.5 9.5h-3v4M5.5 5.5h5M5.5 7.5h3" />
  {:else if name === 'redo'}
    <path d="M10.5 3.5L13 6l-2.5 2.5M13 6H6.5a3.5 3.5 0 000 7H9" />
  {:else if name === 'undo'}
    <path d="M5.5 3.5L3 6l2.5 2.5M3 6h6.5a3.5 3.5 0 010 7H7" />
  {:else if name === 'history'}
    <!-- A clock turned back: the steps one can go back to. -->
    <path d="M2.8 6.2A5.5 5.5 0 113 10M2.5 3v3.3h3.3M8 5v3.2l2.2 1.3" />
  {:else}
    <path d="M6 4l4 4-4 4" />
  {/if}
</svg>

<style>
  .filled {
    fill: currentColor;
  }

  svg {
    fill: none;
    stroke: currentColor;
    stroke-width: 1.5;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
</style>
