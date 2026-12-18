<script lang="ts">
  /**
   * The mark of an unnamed window kept in the list ("Keep in the list", `isKeptUnnamed`): it
   * stays whole when it closes, like a named one. A small icon among the row's other marks
   * (one by one, open at start), with a tooltip and a label for screen readers. Its look is
   * meant to be tried: the icon is `ICON`, the place is where `TreeItem` puts this component.
   */
  import { t } from '@/lib/i18n';
  import Icon from './Icon.svelte';

  const ICON = 'keep';
</script>

<span class="kept" role="img" aria-label={t.treeItem.keptTitle} title={t.treeItem.keptTitle}>
  <Icon name={ICON} />
</span>

<style>
  /* As the row's other marks of a window (`.locked` in TreeItem). */
  .kept {
    display: grid;
    flex: none;
    place-items: center;
    color: var(--text-muted);
  }
</style>
