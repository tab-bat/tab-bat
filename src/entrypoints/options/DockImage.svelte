<script lang="ts">
  import type { DockMode } from '@/lib/settings';

  /**
   * A sketch of the screen for docking: Tab-Bat on the left edge, and where the
   * browser windows go. Drawn, as a picture of windows on a screen says little at this size.
   */
  let { mode }: { mode: DockMode } = $props();
</script>

<svg class="dock-image" viewBox="0 0 240 120" width="168" height="84" aria-hidden="true">
  <!-- The screen. -->
  <rect class="screen" x="1" y="1" width="238" height="118" rx="6" />
  <!-- Tab-Bat: on the left edge, full height, when docked; else somewhere. -->
  {#if mode === 'off'}
    <rect class="tabbat" x="70" y="22" width="50" height="62" rx="3" />
    <rect class="window" x="110" y="12" width="110" height="80" rx="3" />
  {:else}
    <rect class="tabbat" x="6" y="6" width="50" height="108" rx="3" />
    {#if mode === 'all'}
      <rect class="window" x="60" y="6" width="174" height="108" rx="3" />
    {:else}
      <rect class="window" x="96" y="18" width="120" height="80" rx="3" />
    {/if}
  {/if}
  <!-- A few rows in Tab-Bat, so that it reads as the tree. -->
  {#each [0, 1, 2, 3] as row (row)}
    <rect
      class="row"
      x={mode === 'off' ? 76 : 12}
      y={(mode === 'off' ? 30 : 16) + row * 10}
      width={row % 2 ? 28 : 36}
      height="4"
      rx="2"
    />
  {/each}
</svg>

<style>
  .dock-image {
    display: block;
    max-width: 100%;
    margin: 0.2rem 0 0.4rem;
  }

  .screen {
    fill: var(--bg-raised, var(--bg));
    stroke: var(--border);
    stroke-width: 1.5;
  }

  .window {
    fill: color-mix(in srgb, var(--text) 10%, var(--bg));
    stroke: var(--border);
  }

  .tabbat {
    fill: color-mix(in srgb, var(--accent) 22%, var(--bg));
    stroke: var(--accent);
  }

  .row {
    fill: color-mix(in srgb, var(--accent) 60%, var(--bg));
  }
</style>
