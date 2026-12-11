<script lang="ts">
  import { t } from '@/lib/i18n';

  /**
   * At the storage locations and right after one is set up: lists from other devices arrive
   * not loaded here, and the way to Settings → Lists, where the user chooses which to load.
   */
</script>

<p class="hint lists-arrive">
  {t.options.syncListsHint}
  <a href="#lists">{t.options.syncListsChoose}</a>
</p>

<style>
  .lists-arrive a {
    color: var(--accent);
  }
</style>
