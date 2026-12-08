<script lang="ts">
  import { t } from '@/lib/i18n';
  import { CHROME_SHORTCUTS_PAGE, isFirefox, isMac } from '@/lib/platform';
  import { browserShortcuts, shortcuts, type BrowserShortcut } from '@/lib/shortcuts';
  import CopyText from '@/lib/ui/CopyText.svelte';

  /** The level of the two headings, one below the place's own heading. */
  let { heading = 'h3' }: { heading?: 'h3' | 'h4' } = $props();

  /**
   * The shortcuts anywhere in the browser as the browser has them set: undefined while
   * asking, null when it did not say (then nothing is claimed about them).
   */
  let browserKeys = $state<BrowserShortcut[] | null | undefined>();
  Promise.resolve(browser.commands?.getAll()).then(
    (all) => (browserKeys = all ? browserShortcuts(all) : null),
    // ignore: the list says the keys are not known and where to look them up.
    () => (browserKeys = null),
  );
</script>

<!-- One combination stays on one line; a row with two of them may break between them. -->
{#snippet combination(keys: string[])}
  <span class="combination">
    {#each keys as key, j (j)}
      <!-- Macs write keys together (⌘Z), other systems with a plus (Ctrl+Z). -->
      {#if j > 0 && !isMac}+{/if}<kbd>{key}</kbd>
    {/each}
  </span>
{/snippet}

<svelte:element this={heading}>{t.shortcuts.browserHeading}</svelte:element>
{#if browserKeys === null}
  <p class="note">{t.shortcuts.browserUnknown}</p>
{:else if browserKeys}
  <div class="fit">
    <table class="shortcuts" data-testid="browser-shortcuts">
      <tbody>
        {#each browserKeys as shortcut (shortcut.name)}
          <tr>
            <td>
              {#if shortcut.keys.length}
                {@render combination(shortcut.keys)}
              {:else}
                <span class="unset">{t.shortcuts.notSet}</span>
              {/if}
            </td>
            <td>{shortcut.action}</td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
{/if}
<p class="note">
  {isFirefox ? t.shortcuts.changeFirefox : t.shortcuts.changeChrome}
  {#if !isFirefox}
    <!-- Extensions cannot link to the browser's shortcut page: the address to paste. -->
    <CopyText text={CHROME_SHORTCUTS_PAGE} label={t.options.newTabCopyAddress} />
  {/if}
</p>

<svelte:element this={heading}>{t.shortcuts.treeHeading}</svelte:element>
<p class="note">{t.shortcuts.treeIntro}</p>
<div class="fit">
  <table class="shortcuts" data-testid="tree-shortcuts">
    <tbody>
      {#each shortcuts() as shortcut (shortcut.action)}
        <tr>
          <td>
            {#each shortcut.keys as keys, i (i)}
              {#if i > 0}<span class="or">/</span>{/if}
              {@render combination(keys)}
            {/each}
          </td>
          <td>{shortcut.action}</td>
        </tr>
      {/each}
    </tbody>
  </table>
</div>

<style>
  /*
   * The browser's address for its shortcuts does not break by itself: in a narrow help with
   * wider letters (the fonts on Linux) it pushed the help sideways.
   */
  .note {
    overflow-wrap: anywhere;
  }

  /* The room the list has, not the window's: the help dialog is narrower than its window. */
  .fit {
    container-type: inline-size;
  }

  td {
    padding: 0.15rem 1rem 0.15rem 0;
    vertical-align: top;
  }

  /*
   * As wide as one long combination: a row with two long ones breaks between them and
   * leaves the room to what the keys do.
   */
  td:first-child {
    width: 12rem;
  }

  .combination {
    display: inline-block;
    white-space: nowrap;
  }

  .or {
    margin: 0 0.3rem;
    color: var(--text-muted);
  }

  /* Plenty of room: the keys of a row stay on one line. */
  @container (min-width: 40rem) {
    td:first-child {
      width: auto;
      white-space: nowrap;
    }
  }

  /* A narrow place (the side panel, a small window): what the keys do stands below them. */
  @container (max-width: 26rem) {
    table,
    tbody,
    tr,
    td {
      display: block;
    }

    td,
    td:first-child {
      width: auto;
      padding-right: 0;
    }

    td:first-child {
      padding-bottom: 0;
    }

    td:last-child {
      padding-bottom: 0.5rem;
    }
  }

  .unset {
    color: var(--text-muted);
    font-style: italic;
  }

  kbd {
    padding: 0 0.3rem;
    border: 1px solid var(--border);
    border-radius: 3px;
    background: var(--bg-raised);
    font: inherit;
    font-size: 0.9em;
  }
</style>
