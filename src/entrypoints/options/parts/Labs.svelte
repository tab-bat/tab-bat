<script lang="ts">
  import SettingMark from '../marks/SettingMark.svelte';
  import { own } from '@/lib/guards';
  import { t } from '@/lib/i18n';
  import {
    LAB_IDS,
    labOptions,
    labsOf,
    startsOn,
    withLab,
    type ChoiceLabId,
    type LabId,
  } from '@/lib/labs';
  import { editValue, labsSetting } from '@/lib/settings';
  import { save } from './save.svelte';
  import { follow } from '../follow';

  // Labs: experiments on this device, each a switch or a choice among options.
  let labs = $state(labsOf(undefined));
  void labsSetting.getValue().then((value) => (labs = labsOf(value)));
  follow(labsSetting, (value) => (labs = labsOf(value)));

  function setLab(id: LabId, value: boolean | string) {
    // The stored choice is checked again in `withLab`: a value that does not fit is dropped.
    labs = labsOf(withLab(labs, id, value));
    void save(editValue(labsSetting, (now) => withLab(now, id, value)));
  }

  // Pages for titles open in a private window only where Tab-Bat may use one; otherwise the
  // experiment is off, and its line says why.
  let privateAllowed = $state(true);
  void Promise.resolve()
    .then(() => browser.extension.isAllowedIncognitoAccess())
    .then((allowed) => (privateAllowed = allowed))
    // ignore: not known: offered, and the background asks again before it uses one.
    .catch(() => undefined);
  const refused = (id: LabId) => id === 'titlesPrivate' && !privateAllowed;

  /** The texts of a choice's options. */
  const optionText = (id: LabId, option: string) =>
    own(t.options.labsOptions[id as ChoiceLabId] as Record<string, string>, option) ?? option;
</script>

<p class="intro">{t.options.labsIntro}</p>
{#each LAB_IDS as id (id)}
  {@const options = labOptions(id)}
  {#if options.length > 0}
    <label class="field choice">
      <span>{t.options.labsNames[id]}<SettingMark keys={['labs']} /></span>
      <select
        value={labs[id]}
        data-lab={id}
        onchange={(event) => setLab(id, event.currentTarget.value)}
      >
        {#each options as option (option)}
          <option value={option}>{optionText(id, option)}</option>
        {/each}
      </select>
      <span class="hint">
        {t.options.labsHints[id]}{startsOn(id) ? ` ${t.options.labsOnAtFirst}` : ''}
      </span>
    </label>
  {:else}
    <label>
      <input
        type="checkbox"
        data-lab={id}
        checked={labs[id] === true && !refused(id)}
        disabled={refused(id)}
        onchange={(event) => setLab(id, event.currentTarget.checked)}
      />
      <span>{t.options.labsNames[id]}<SettingMark keys={['labs']} /></span>
      <span class="hint">
        {t.options.labsHints[id]}{startsOn(id) ? ` ${t.options.labsOnAtFirst}` : ''}
        {refused(id) ? ` ${t.options.labsPrivateNotAllowed}` : ''}
      </span>
    </label>
  {/if}
{/each}

<style>
  .intro {
    margin: 0 0 0.6rem;
  }

  /* A choice: its name above, the options below it, then the line on what it changes. */
  .choice {
    display: grid;
    gap: 0.2rem;
    justify-items: start;
    margin-bottom: 0.5rem;
  }
</style>
