<script lang="ts">
  import { t } from '@/lib/i18n';
  import { isFirefox } from '@/lib/platform';
  import Section from '../Section.svelte';
  import Lists from '../Lists.svelte';
  import SectionSync from '../marks/SectionSync.svelte';
  import ClickMode from '../parts/ClickMode.svelte';
  import PartialWindow from '../parts/PartialWindow.svelte';
  import OpenLoad from '../parts/OpenLoad.svelte';
  import OpenWarning from '../parts/OpenWarning.svelte';
  import Containers from '../parts/Containers.svelte';
  import NewTab from '../parts/NewTab.svelte';
  import ArrangeTabStrip from '../parts/ArrangeTabStrip.svelte';
  import MoveIntoSaved from '../parts/MoveIntoSaved.svelte';
  import SayAlreadyThere from '../parts/SayAlreadyThere.svelte';
  import LinkMenu from '../parts/LinkMenu.svelte';
  import Autostart from '../parts/Autostart.svelte';
  import BrowserStart from '../parts/BrowserStart.svelte';
  import Dock, { canDock } from '../parts/Dock.svelte';
  import QuickListPopup from '../parts/QuickListPopup.svelte';
  import ToolbarBadge from '../parts/ToolbarBadge.svelte';
  import Profile from '../parts/Profile.svelte';
  import SettingMark from '../marks/SettingMark.svelte';
  import Colors from '../parts/Colors.svelte';
  import WindowLabel from '../parts/WindowLabel.svelte';
  import DropPreview from '../parts/DropPreview.svelte';
  import DropBlock from '../parts/DropBlock.svelte';
  import Motion from '../parts/Motion.svelte';
  import Language from '../parts/Language.svelte';
  import Search from '../parts/Search.svelte';
  import CleanupInterval from '../parts/CleanupInterval.svelte';
  import CleanupAge from '../parts/CleanupAge.svelte';
  import PrivateIntro from '../parts/PrivateIntro.svelte';
  import PrivateClose from '../parts/PrivateClose.svelte';
  import PrivateAsks from '../parts/PrivateAsks.svelte';

  /**
   * The page "Settings": how Tab-Bat behaves, by the question one asks. Each section that
   * can sync has its sync switch at the heading (one group per section, decision 0013).
   */
</script>

<Section id="clicking" title={t.options.clicking} resets="clicking">
  {#snippet markEnd()}<SectionSync groups={['clicking']} />{/snippet}
  <ClickMode />
  <PartialWindow />
  <OpenLoad />
  <OpenWarning />
  {#if isFirefox}
    <Containers />
  {/if}
</Section>

<Section id="new-tabs" title={t.options.newTabs} resets="newTabs">
  {#snippet markEnd()}<SectionSync groups={['newTabs']} />{/snippet}
  <NewTab />
  <ArrangeTabStrip />
  <MoveIntoSaved />
  <SayAlreadyThere />
  <LinkMenu />
</Section>

<Section id="window" title={t.options.tabBatWindow} resets="window">
  {#snippet markEnd()}<SectionSync groups={['window']} />{/snippet}
  <Autostart />
  <BrowserStart />
  <QuickListPopup />
  <ToolbarBadge />
  <Section id="profile" level={3} title={t.options.profileHeading}>
    {#snippet mark()}<SettingMark keys={['profile']} heading />{/snippet}
    <Profile />
  </Section>
  {#if canDock()}
    <Section id="dock" level={3} title={t.options.dockHeading}>
      <Dock />
    </Section>
  {/if}
</Section>

<Section id="appearance" title={t.options.appearance} resets="appearance">
  {#snippet markEnd()}<SectionSync groups={['appearance']} />{/snippet}
  <Colors />
  <WindowLabel />
  <DropPreview />
  <DropBlock />
  <Motion />
  <Language />
</Section>

<Section id="search" title={t.options.searchHeading} resets="search">
  {#snippet markEnd()}<SectionSync groups={['search']} />{/snippet}
  <Search />
</Section>

<Lists />

<Section id="cleanup" title={t.options.cleanupOld} resets="cleanup">
  {#snippet markEnd()}<SectionSync groups={['cleanup']} />{/snippet}
  <p class="intro">{t.options.cleanupIntro}</p>
  <CleanupInterval />
  <CleanupAge />
</Section>

<Section id="private" title={t.options.privateHeading} resets="private">
  {#snippet markEnd()}<SectionSync groups={['private']} />{/snippet}
  <PrivateIntro />
  <PrivateClose />
  <PrivateAsks />
</Section>

<style>
  .intro {
    margin: 0 0 0.6rem;
  }
</style>
