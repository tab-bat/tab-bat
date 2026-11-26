<script lang="ts">
  import type { Snippet } from 'svelte';

  /**
   * Settings a new user rarely needs, folded away at the end of a section. Open from the
   * start when `open` says so (a choice in it is in effect), so that it is not hidden.
   */
  let {
    label,
    open = false,
    children,
  }: { label: string; open?: boolean; children: Snippet } = $props();
  // Read once: a later change of the choice in it does not fold it shut under the mouse.
  // svelte-ignore state_referenced_locally
  const openAtFirst = open;
</script>

<details class="more" open={openAtFirst}>
  <summary>{label}</summary>
  <div class="more-body">
    {@render children()}
  </div>
</details>

<style>
  .more {
    margin: 0.75rem 0 0.25rem;
  }

  summary {
    color: var(--accent);
    cursor: pointer;
  }

  summary:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }

  /* No indent: the settings in it keep the columns of the page. */
  .more-body {
    margin-top: 0.4rem;
  }
</style>
