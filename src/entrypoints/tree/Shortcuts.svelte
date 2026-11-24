<script lang="ts">
  import { isMac } from '@/lib/platform';
  import { shortcuts } from '@/lib/shortcuts';
</script>

<table class="shortcuts">
  <tbody>
    {#each shortcuts() as shortcut (shortcut.action)}
      <tr>
        <td>
          {#each shortcut.keys as combination, i (i)}
            {#if i > 0}<span class="or">/</span>{/if}
            {#each combination as key, j (j)}
              <!-- Macs write keys together (⌘Z), other systems with a plus (Ctrl+Z). -->
              {#if j > 0 && !isMac}+{/if}<kbd>{key}</kbd>
            {/each}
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

  kbd {
    padding: 0 0.3rem;
    border: 1px solid var(--border);
    border-radius: 3px;
    background: var(--bg-raised);
    font: inherit;
    font-size: 0.9em;
  }
</style>
