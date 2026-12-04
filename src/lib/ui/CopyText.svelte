<script lang="ts">
  /**
   * Copies a text shown next to the button (an address the page cannot link to, a key) and
   * says that it did. The text itself stays in the page, to select by hand as well.
   */
  import { t } from '@/lib/i18n';

  let { text, label }: { text: string; label: string } = $props();

  let copied = $state(false);
  let timer: ReturnType<typeof setTimeout> | undefined;

  async function copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // ignore: not copied, and not said to be: the text next to the button can be selected.
      return;
    }
    copied = true;
    clearTimeout(timer);
    timer = setTimeout(() => (copied = false), 3000);
  }

  $effect(() => () => clearTimeout(timer));
</script>

<span class="copy-text">
  <button class="btn" type="button" onclick={copy}>{label}</button>
  <!-- Always in the page, so that a screen reader hears the text arrive. -->
  <span class="said" role="status">{copied ? t.common.copied : ''}</span>
</span>

<style>
  .copy-text {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.25rem 0.5rem;
  }

  .said {
    color: var(--text-muted);
  }
</style>
