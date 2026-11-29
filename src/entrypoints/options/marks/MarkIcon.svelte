<script lang="ts">
  import { t } from '@/lib/i18n';

  /**
   * One small icon with its explanation as tooltip and accessible name: this device only
   * (a screen), synced (two circling arrows in the accent color), or not synced (the arrows
   * grey, struck through). A button only to be focusable, so that the explanation can be
   * read without a mouse; with `onclick` and `pressed` it is a switch (the per-section look).
   */
  let {
    kind,
    label,
    tip,
    pressed,
    onclick,
  }: {
    kind: 'device' | 'synced' | 'off';
    /** The accessible name; the device icon explains itself. */
    label?: string;
    /** The tooltip, when it says more than the name (a switch's state). */
    tip?: string;
    pressed?: boolean;
    onclick?: () => void;
  } = $props();

  const text = $derived(label ?? t.options.deviceOnlyTitle);
</script>

<button
  type="button"
  class="icon {kind}"
  class:switch={onclick !== undefined}
  title={tip ?? text}
  aria-label={text}
  aria-pressed={pressed}
  {onclick}
>
  {#if kind === 'device'}
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
      <rect
        x="1.5"
        y="2.5"
        width="13"
        height="8.5"
        rx="1"
        fill="none"
        stroke="currentColor"
        stroke-width="1.4"
      />
      <path d="M5.5 14h5M8 11v3" stroke="currentColor" stroke-width="1.4" />
    </svg>
  {:else}
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
      <g fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round">
        <path d="M13.2 6.2A5.4 5.4 0 0 0 3.4 4.6" />
        <path d="M2.8 9.8a5.4 5.4 0 0 0 9.8 1.6" />
        <path d="M3.2 1.8v3h3" stroke-linejoin="round" />
        <path d="M12.8 14.2v-3h-3" stroke-linejoin="round" />
        {#if kind === 'off'}
          <path d="M2 14 14 2" />
        {/if}
      </g>
    </svg>
  {/if}
</button>

<style>
  .icon {
    display: inline-flex;
    margin: 0 0 0 0.35rem;
    padding: 0;
    border: 0;
    background: none;
    color: var(--text-muted);
    vertical-align: -0.1em;
    cursor: help;
  }

  .synced {
    color: var(--accent);
  }

  /* As a switch: a little larger, with room to click. */
  .switch {
    padding: 0.2rem;
    border: 1px solid transparent;
    border-radius: 4px;
    cursor: pointer;
  }

  .switch svg {
    width: 18px;
    height: 18px;
  }

  .switch:hover {
    border-color: var(--border);
  }

  .icon:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }
</style>
