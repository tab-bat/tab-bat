<script lang="ts">
  import { t } from '@/lib/i18n';
  import { defaultShown, type DefaultedSetting } from '@/lib/setting-defaults';
  import { marksOf } from './marks';

  /**
   * "DEFAULT hourly" under a number, a list or a switch: a small caption and the value, set
   * apart from the hint above it. `label` names a choice as its list does; a number and a
   * switch say it by themselves.
   */
  let {
    setting,
    label,
  }: { setting: DefaultedSetting; label?: (value: string | number | boolean) => string } = $props();
  const marks = marksOf();
  const text = $derived.by(() => {
    const shown = defaultShown(setting);
    if (shown.kind === 'switch') return shown.on ? t.options.defaultOn : t.options.defaultOff;
    if (shown.kind === 'number') return String(shown.value);
    return label ? label(shown.value) : String(shown.value);
  });
</script>

{#if marks}
  <span class="hint default">
    <span class="caption">{t.options.defaultMark}</span>
    <span class="value">{text}</span>
  </span>
{/if}

<style>
  .default {
    margin-top: 0.2rem;
    font-size: 0.82em;
  }

  /* The same caption as at the default choice (DefaultChoice.svelte). */
  .caption {
    margin-right: 0.2rem;
    color: var(--text-muted);
    font-size: 0.85em;
    font-weight: 600;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  .value {
    color: var(--text);
  }
</style>
