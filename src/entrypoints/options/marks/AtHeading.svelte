<script lang="ts">
  import type { Snippet } from 'svelte';
  import { markedAtHeading } from './marks';

  /** The settings inside, without "this device only" each: their section heading says it. */
  let { children }: { children: Snippet } = $props();
  markedAtHeading();
</script>

{@render children()}
