<script lang="ts">
  import SettingMark from '../marks/SettingMark.svelte';
  import { t } from '@/lib/i18n';
  import { LAB_IDS, labsOf, startsOn, withLab, type LabId } from '@/lib/labs';
  import { editValue, labsSetting } from '@/lib/settings';
  import { save } from './save.svelte';

  // Labs: experiments, each on or off on this device.
  let labs = $state(labsOf(undefined));
  void labsSetting.getValue().then((value) => (labs = labsOf(value)));
  labsSetting.watch((value) => (labs = labsOf(value)));

  function setLab(id: LabId, on: boolean) {
    labs = { ...labs, [id]: on };
    void save(editValue(labsSetting, (now) => withLab(now, id, on)));
  }
</script>

<p class="intro">{t.options.labsIntro}</p>
{#each LAB_IDS as id (id)}
  <label>
    <input
      type="checkbox"
      checked={labs[id]}
      onchange={(event) => setLab(id, event.currentTarget.checked)}
    />
    <span>{t.options.labsNames[id]}<SettingMark keys={['labs']} /></span>
    <span class="hint">
      {t.options.labsHints[id]}{startsOn(id) ? ` ${t.options.labsOnAtFirst}` : ''}
    </span>
  </label>
{/each}

<style>
  .intro {
    margin: 0 0 0.6rem;
  }
</style>
