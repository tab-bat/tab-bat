<script lang="ts">
  import DefaultChoice from '../marks/DefaultChoice.svelte';
  import { t } from '@/lib/i18n';
  import { customColorsSetting, themeSetting, type Theme } from '@/lib/settings';
  import {
    activePreset,
    colorLabel,
    colorsOf,
    isMainPreset,
    MAIN_PRESETS,
    moreColorsInUse,
    presetLabel,
    THEME_COLORS,
    THEME_PRESETS,
    withColor,
    type CustomColors,
    type ThemeColor,
    type ThemePreset,
  } from '@/lib/themes';
  import More from '../More.svelte';
  import { save } from './save.svelte';
  import { follow } from '../follow';

  /** The color theme, more themes and the color editor. Shown once read. */
  let theme = $state<Theme>(themeSetting.fallback);
  let loaded = $state(false);
  void themeSetting.getValue().then((colors) => {
    theme = colors;
    loaded = true;
  });
  follow(themeSetting, (colors) => (theme = colors));

  /** Colours the user changed, and whether the system is dark (for "like the system"). */
  let customColors = $state<CustomColors>(customColorsSetting.fallback);
  void customColorsSetting.getValue().then((colors) => (customColors = colors));
  follow(customColorsSetting, (colors) => (customColors = colors));
  const darkScheme = matchMedia('(prefers-color-scheme: dark)');
  let systemDark = $state(darkScheme.matches);
  $effect(() => {
    const onChange = () => (systemDark = darkScheme.matches);
    darkScheme.addEventListener('change', onChange);
    return () => darkScheme.removeEventListener('change', onChange);
  });

  /** The preset whose colours one edits: for "like the system" light or dark. */
  const editedPreset = $derived(activePreset(theme, systemDark));
  const editedColors = $derived(colorsOf(editedPreset, customColors));
  const hasChanges = (preset: ThemePreset) =>
    customColors[preset.id as keyof CustomColors] !== undefined;

  function setColor(key: ThemeColor, color: string) {
    customColors = withColor(customColors, editedPreset, key, color);
    void save(customColorsSetting.setValue($state.snapshot(customColors)));
  }

  function resetColors() {
    const next = { ...customColors };
    delete next[editedPreset.id as keyof CustomColors];
    customColors = next;
    void save(customColorsSetting.setValue(next));
  }
</script>

{#snippet swatch(preset: ThemePreset)}
  {@const colors = colorsOf(preset, customColors)}
  <span
    class="swatch"
    data-no-search
    style:background={colors.bg}
    style:color={colors.text}
    style:border-color={colors.saved}
  >
    Aa
    <span class="dot" style:background={colors.accent}></span>
    <span class="dot" style:background={colors.open}></span>
    <span class="dot" style:background={colors.note}></span>
  </span>
{/snippet}

{#snippet themeChoice(preset: ThemePreset)}
  <label class="theme">
    <input
      type="radio"
      name="theme"
      checked={theme === preset.id}
      onchange={() => save(themeSetting.setValue((theme = preset.id as Theme)))}
    />
    {@render swatch(preset)}
    <span>
      {hasChanges(preset)
        ? t.options.customized(presetLabel(preset.id))
        : presetLabel(preset.id)}<DefaultChoice setting="theme" value={preset.id} />
    </span>
  </label>
{/snippet}

{#if loaded}
  <fieldset>
    <legend>{t.options.colors}</legend>
    <div class="themes">
      <label class="theme">
        <input
          type="radio"
          name="theme"
          checked={theme === 'system'}
          onchange={() => save(themeSetting.setValue((theme = 'system')))}
        />
        <span class="pair">
          {@render swatch(THEME_PRESETS[0])}
          {@render swatch(THEME_PRESETS[1])}
        </span>
        <span>{t.options.likeSystem}<DefaultChoice setting="theme" value="system" /></span>
      </label>
      <!-- Light and its high contrast side by side, below them dark and its high contrast. -->
      {#each MAIN_PRESETS as preset (preset.id)}
        {@render themeChoice(preset)}
      {/each}
    </div>
  </fieldset>

  <!-- The other presets and the editor: rarely changed after the first day. -->
  <div class="colors-more">
    <More label={t.options.moreColors} open={moreColorsInUse(theme, customColors)}>
      <div class="themes" role="group" aria-label={t.options.moreColors}>
        {#each THEME_PRESETS.filter((preset) => !isMainPreset(preset)) as preset (preset.id)}
          {@render themeChoice(preset)}
        {/each}
      </div>
      <details class="custom-colors">
        <summary>{t.options.customizeColors(presetLabel(editedPreset.id))}</summary>
        {#if theme === 'system'}
          <p class="hint-text">
            {systemDark
              ? t.options.systemIsDark(presetLabel(editedPreset.id))
              : t.options.systemIsLight(presetLabel(editedPreset.id))}
          </p>
        {/if}
        <div class="color-grid">
          {#each THEME_COLORS as color (color.key)}
            <label>
              <input
                type="color"
                value={editedColors[color.key]}
                oninput={(event) => setColor(color.key, event.currentTarget.value)}
              />
              {colorLabel(color.key)}
              {#if editedColors[color.key] !== editedPreset.colors[color.key]}
                <span class="changed">{t.options.changed}</span>
              {/if}
            </label>
          {/each}
        </div>
        <button class="reset" disabled={!hasChanges(editedPreset)} onclick={resetColors}>
          {t.options.resetTo(presetLabel(editedPreset.id))}
        </button>
        <p class="hint-text">{t.options.mixedHint}</p>
      </details>
    </More>
  </div>
{/if}

<style>
  .themes {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(11rem, 1fr));
    gap: 0.2rem 0.8rem;
  }

  /* The shown presets in pairs: light beside its high contrast, dark beside its own. */
  fieldset .themes {
    grid-template-columns: repeat(2, minmax(0, 15rem));
  }

  /* "Like the system" on a line of its own, above the pairs. */
  fieldset .themes > .theme:first-child {
    grid-column: 1 / -1;
  }

  .theme {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    margin: 0.15rem 0;
  }

  .pair {
    display: inline-flex;
  }

  .pair .swatch:first-child {
    border-radius: 4px 0 0 4px;
  }

  .pair .swatch:last-child {
    border-left: 0;
    border-radius: 0 4px 4px 0;
  }

  .swatch {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    padding: 0 0.3rem;
    border: 1px solid;
    border-radius: 4px;
    font-size: 0.8rem;
    font-weight: 600;
    line-height: 1.4rem;
  }

  .dot {
    width: 0.45rem;
    height: 0.45rem;
    border-radius: 50%;
  }

  .custom-colors summary {
    cursor: pointer;
  }

  .color-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(15rem, 1fr));
    gap: 0 1rem;
    margin: 0.4rem 0 0.6rem;
  }

  .color-grid label {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    margin: 0.2rem 0;
  }

  input[type='color'] {
    width: 2.2rem;
    height: 1.5rem;
    padding: 0 2px;
    border: 1px solid var(--border);
    border-radius: 4px;
    background: var(--bg);
    cursor: pointer;
  }

  .changed {
    color: var(--text-muted);
    font-size: 0.85em;
  }

  .hint-text {
    margin: 0.4rem 0 0;
    color: var(--text-muted);
    font-size: 0.9em;
  }

  .reset {
    padding: 0.25rem 0.7rem;
    border: 1px solid var(--border);
    border-radius: 4px;
    background: var(--bg-raised);
    color: inherit;
    font: inherit;
    cursor: pointer;
  }

  .reset:disabled {
    opacity: 0.5;
    cursor: default;
  }
</style>
