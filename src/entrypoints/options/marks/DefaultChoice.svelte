<script lang="ts">
  import { t } from '@/lib/i18n';
  import { isDefaultChoice, type DefaultedSetting } from '@/lib/setting-defaults';
  import { marksOf } from './marks';

  /** "DEFAULT" after the one choice of a setting that is its default. */
  let { setting, value }: { setting: DefaultedSetting; value: unknown } = $props();
  const shown = $derived(marksOf() !== undefined && isDefaultChoice(setting, value));
</script>

{#if shown}
  <span class="caption">{t.options.defaultMark}</span>
{/if}

<style>
  /* The same caption as under the other controls (DefaultHint.svelte). */
  .caption {
    margin-left: 0.45rem;
    color: var(--text-muted);
    font-size: 0.7em;
    font-weight: 600;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    white-space: nowrap;
  }
</style>
