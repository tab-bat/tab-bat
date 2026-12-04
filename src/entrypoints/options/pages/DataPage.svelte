<script lang="ts">
  import { t } from '@/lib/i18n';
  import Section from '../Section.svelte';
  import SyncSettings from '../SyncSettings.svelte';
  import WaitingSettings from '../WaitingSettings.svelte';
  import BackupOverview from '../BackupOverview.svelte';
  import AtHeading from '../marks/AtHeading.svelte';
  import SectionSync from '../marks/SectionSync.svelte';
  import SettingMark from '../marks/SettingMark.svelte';
  import DeviceName from '../parts/DeviceName.svelte';
  import DeviceList from '../parts/DeviceList.svelte';
  import FollowActiveTab from '../parts/FollowActiveTab.svelte';
  import SettingsSync from '../parts/SettingsSync.svelte';
  import BackupInterval from '../parts/BackupInterval.svelte';
  import BackupsKept from '../parts/BackupsKept.svelte';
  import DownloadBackup from '../parts/DownloadBackup.svelte';
  import ExportLists from '../parts/ExportLists.svelte';
  import SettingsOut from '../parts/SettingsOut.svelte';
  import SettingsIn from '../parts/SettingsIn.svelte';
  import ForgetPlaces from '../parts/ForgetPlaces.svelte';

  /**
   * The page "Data and devices": where the backups are, this device's name before the
   * storage locations (it goes along when one is connected), the other devices, which
   * settings sync, the backups, taking things along as a file, and last forgetting the
   * storage locations.
   */
</script>

<BackupOverview />

<Section id="this-device" title={t.options.thisDevice}>
  {#snippet mark()}<SettingMark keys={['sync']} heading />{/snippet}
  <AtHeading><DeviceName label={t.options.deviceName} /></AtHeading>
</Section>

<SyncSettings>
  {#snippet mark()}<SettingMark keys={['sync']} heading />{/snippet}
</SyncSettings>

<Section id="other-devices" title={t.options.otherDevices}>
  {#snippet mark()}<SettingMark keys={['roomsMirrorActive']} heading />{/snippet}
  <AtHeading>
    <DeviceList />
    <FollowActiveTab />
  </AtHeading>
</Section>

<Section id="also-sync" title={t.options.alsoSync} contains={['transfer-waiting']}>
  {#snippet mark()}<SettingMark keys={['settingsSync']} heading />{/snippet}
  <SettingsSync />
  <WaitingSettings />
</Section>

<Section id="backups-local" title={t.options.backupHeading} resets="backups">
  {#snippet markEnd()}<SectionSync groups={['backups']} />{/snippet}
  <p class="intro">{t.options.backupIntro}</p>
  <BackupInterval />
  <BackupsKept />
  <DownloadBackup />
</Section>

<Section id="take-along" title={t.options.takeAlong} contains={['transfer-out', 'transfer-in']}>
  <p class="intro">{t.options.takeAlongIntro}</p>
  <Section id="transfer-out" level={3} title={t.options.transferOut}>
    <SettingsOut />
  </Section>
  <Section id="transfer-in" level={3} title={t.options.transferIn}>
    <SettingsIn />
  </Section>
</Section>

<Section id="export" title={t.options.exportHeading}>
  <p class="intro">{t.options.exportIntro}</p>
  <ExportLists />
</Section>

<!-- Last: it destroys (the settings of the storage locations here, nothing in them). -->
<Section id="forget-places" title={t.options.forgetAllHeading} danger>
  <ForgetPlaces />
</Section>

<style>
  .intro {
    margin: 0 0 0.6rem;
  }
</style>
