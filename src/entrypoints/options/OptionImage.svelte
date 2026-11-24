<script lang="ts">
  import { locale } from '@/lib/i18n';

  /**
   * A small picture of what a setting does, made by `npm run options-images`: in
   * the language of the page, light or dark as the page is (both are there, the colours
   * choose).
   */
  let { name, alt = '' }: { name: string; alt?: string } = $props();

  const lang = locale() === 'de' ? 'de' : 'en';
  const src = (scheme: 'light' | 'dark') =>
    browser.runtime.getURL(`/options-images/${name}-${lang}-${scheme}.webp` as '/');
</script>

<span class="option-image">
  <img class="light" src={src('light')} {alt} loading="lazy" />
  <img class="dark" src={src('dark')} alt="" aria-hidden="true" loading="lazy" />
</span>
