<script lang="ts">
  import { t } from '@/lib/i18n';
  import { CHROME_SHORTCUTS_PAGE, isFirefox, isMac } from '@/lib/platform';
  import { browserShortcuts, shortcuts, type BrowserShortcut } from '@/lib/shortcuts';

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

{#snippet combination(keys: string[])}
  {#each keys as key, j (j)}
    <!-- Macs write keys together (⌘Z), other systems with a plus (Ctrl+Z). -->
    {#if j > 0 && !isMac}+{/if}<kbd>{key}</kbd>
  {/each}
{/snippet}

<svelte:element this={heading}>{t.shortcuts.browserHeading}</svelte:element>
{#if browserKeys === null}
  <p class="note">{t.shortcuts.browserUnknown}</p>
{:else if browserKeys}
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
{/if}
<p class="note">
  {isFirefox ? t.shortcuts.changeFirefox : t.shortcuts.changeChrome}
  {#if !isFirefox}
    <!-- Extensions cannot link to the browser's shortcut page: the address to paste. -->
    <button
      class="btn"
      type="button"
      onclick={() => void navigator.clipboard.writeText(CHROME_SHORTCUTS_PAGE)}
      >{t.options.newTabCopyAddress}</button
    >
  {/if}
</p>

<svelte:element this={heading}>{t.shortcuts.treeHeading}</svelte:element>
<p class="note">{t.shortcuts.treeIntro}</p>
<table class="shortcuts">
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

<style>
  td {
    padding: 0.15rem 1rem 0.15rem 0;
    vertical-align: top;
  }

  td:first-child {
    white-space: nowrap;
  }

  .or {
    margin: 0 0.3rem;
    color: var(--text-muted);
  }

  .unset {
    color: var(--text-muted);
    font-style: italic;
  }

  .note .btn {
    margin-left: 0.5rem;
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
