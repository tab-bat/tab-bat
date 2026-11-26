<script lang="ts">
  /**
   * Copies an address the page cannot link to (a page of the browser itself) and says that
   * it did. The text next to the button names the address, to select by hand as well.
   */
  import { t } from '@/lib/i18n';

  let { address }: { address: string } = $props();

  let copied = $state(false);
  let timer: ReturnType<typeof setTimeout> | undefined;

  async function copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(address);
    } catch {
      // ignore: not copied, and not said to be: the text next to the button names the address.
      return;
    }
    copied = true;
    clearTimeout(timer);
    timer = setTimeout(() => (copied = false), 3000);
  }

  $effect(() => () => clearTimeout(timer));
</script>

<span class="copy-address">
  <button class="btn" type="button" onclick={copy}>{t.options.newTabCopyAddress}</button>
  <!-- Always in the page, so that a screen reader hears the text arrive. -->
  <span class="said" role="status">{copied ? t.common.copied : ''}</span>
</span>

<style>
  .copy-address {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.25rem 0.5rem;
  }

  .said {
    color: var(--text-muted);
  }
</style>
