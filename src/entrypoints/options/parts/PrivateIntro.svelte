<script lang="ts">
  import { t } from '@/lib/i18n';

  /** Whether the browser lets Tab-Bat see private windows at all. */
  let privateAllowed = $state<boolean | undefined>();
  void browser.extension
    .isAllowedIncognitoAccess()
    .then((allowed) => (privateAllowed = allowed))
    // ignore: unknown: no hint about private windows is shown.
    .catch(() => undefined);
</script>

<p class="intro">
  {privateAllowed === false ? t.options.privateNotAllowed : t.options.privateIntro}
</p>

<style>
  .intro {
    margin: 0 0 0.6rem;
  }
</style>
