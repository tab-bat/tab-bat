<script lang="ts">
  import { t } from '@/lib/i18n';
  import Shortcuts from '../../tree/Shortcuts.svelte';
  import { openHelp } from '../open-help';

  /** The page "Keyboard shortcuts": nothing to set, the keys as they are bound. */
</script>

<p class="intro">{t.options.shortcutsIntro}</p>
<Shortcuts />
<p class="help-link">
  <button type="button" class="link" onclick={() => void openHelp('shortcuts')}>
    {t.options.moreInHelp}
  </button>
</p>

<style>
  .intro {
    margin: 0 0 0.8rem;
  }

  .help-link {
    margin: var(--space-3) 0;
    font-size: 0.9em;
  }

  .link {
    padding: 0;
    border: 0;
    background: none;
    color: var(--accent);
    font: inherit;
    text-decoration: underline;
    cursor: pointer;
  }
</style>
