<script lang="ts">
  import { isPortableKey } from '@/lib/portable-settings';
  import { marksOf } from './marks';
  import MarkIcon from './MarkIcon.svelte';

  /**
   * "This device only" right after a single setting's label (or a section's heading with
   * `heading`), when none of its storage keys travels with the sync. No keys: a setting of
   * the browser itself (a permission). Nothing while no storage location is set up.
   */
  let { keys, heading = false }: { keys: readonly string[]; heading?: boolean } = $props();
  const marks = marksOf();
  const shown = $derived(
    marks !== undefined &&
      marks.sync.storage &&
      (heading || marks.deviceOnly) &&
      !keys.some(isPortableKey),
  );
</script>

{#if shown}
  <MarkIcon kind="device" />
{/if}
