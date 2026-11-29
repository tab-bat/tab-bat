<script lang="ts">
  import { t } from '@/lib/i18n';
  import { LAB_IDS } from '@/lib/labs';
  import Section from '../Section.svelte';
  import ResetSettings from '../ResetSettings.svelte';
  import AtHeading from '../marks/AtHeading.svelte';
  import SettingMark from '../marks/SettingMark.svelte';
  import Labs from '../parts/Labs.svelte';
  import StartOver from '../parts/StartOver.svelte';

  /**
   * The page "Advanced": experiments (only while there are any), settings back to their
   * defaults, starting over.
   */
</script>

<!-- Experiments first (decision 0013); "Start over" stays last. -->
{#if LAB_IDS.length > 0}
  <Section id="labs" title={t.options.labs}>
    {#snippet mark()}<SettingMark keys={['labs']} heading />{/snippet}
    <AtHeading><Labs /></AtHeading>
  </Section>
{/if}
<ResetSettings />
<Section id="start-over" title={t.options.startOver} danger>
  <StartOver />
</Section>
