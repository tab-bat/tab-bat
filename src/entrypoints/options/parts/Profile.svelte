<script lang="ts">
  import DefaultHint from '../marks/DefaultHint.svelte';
  import { t } from '@/lib/i18n';
  import { MAX_PROFILE_NAME_LENGTH } from '@/lib/limits';
  import {
    cleanProfileName,
    PROFILE_COLORS,
    PROFILE_DEFAULT,
    profileOf,
    type ProfileColorId,
    type ProfileSetting,
  } from '@/lib/profile';
  import { editValue, profileSetting, syncSetting } from '@/lib/settings';
  import { save } from './save.svelte';
  import { follow } from '../follow';

  /**
   * This profile's name and color, and whether they are shown (`profile.ts`). The values stay
   * when it is switched off. Each change is an edit of the setting as stored then.
   */
  let profile = $state<ProfileSetting>(PROFILE_DEFAULT);
  void profileSetting.getValue().then(
    (stored) => (profile = profileOf(stored)),
    // ignore: not readable: the defaults show until the next change of the setting.
    () => undefined,
  );
  follow(profileSetting, (stored) => (profile = profileOf(stored)));

  /** The sync's name of this device: suggested as the name when it is switched on. */
  let deviceName = $state('');
  void syncSetting.getValue().then(
    (sync) => (deviceName = cleanProfileName(sync.machineName)),
    // ignore: not readable: no name is suggested.
    () => undefined,
  );
  follow(syncSetting, (sync) => (deviceName = cleanProfileName(sync.machineName)));

  const change = (edit: (now: ProfileSetting) => ProfileSetting) =>
    save(editValue(profileSetting, (stored) => edit(profileOf(stored))));

  function switchTo(show: boolean) {
    const suggested = deviceName;
    profile = { ...profile, show };
    void change((now) => ({ ...now, show, name: show && !now.name ? suggested : now.name }));
  }

  function rename(field: HTMLInputElement) {
    const cleaned = cleanProfileName(field.value);
    // The name as it is stored, also when only spaces at its ends went: `profile` is the same
    // then, and would not write the field again.
    field.value = cleaned;
    profile = { ...profile, name: cleaned };
    void change((now) => ({ ...now, name: cleaned }));
  }

  function recolor(color: ProfileColorId) {
    profile = { ...profile, color };
    void change((now) => ({ ...now, color }));
  }
</script>

<label>
  <input
    type="checkbox"
    checked={profile.show}
    onchange={(event) => switchTo(event.currentTarget.checked)}
  />
  {t.options.profileShow}
  <span class="hint">{t.options.profileShowHint}</span>
  <DefaultHint setting="profileShow" />
</label>
<label class="field">
  <span>{t.options.profileName}</span>
  <input
    type="text"
    placeholder={deviceName}
    maxlength={MAX_PROFILE_NAME_LENGTH}
    value={profile.name}
    onchange={(event) => rename(event.currentTarget)}
  />
  <span class="hint">{t.options.profileNameHint}</span>
</label>
<fieldset>
  <legend>{t.options.profileColor}</legend>
  <div class="profile-colors">
    {#each PROFILE_COLORS as color (color.id)}
      <label>
        <input
          type="radio"
          name="profile-color"
          checked={profile.color === color.id}
          onchange={() => recolor(color.id)}
        />
        <span class="color">
          <span class="swatch" style:background={color.icon.fill} aria-hidden="true"></span>
          {t.options.profileColors[color.id]}
        </span>
      </label>
    {/each}
  </div>
  <span class="hint">{t.options.profileColorHint}</span>
</fieldset>

<style>
  .profile-colors {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem 1rem;
  }

  .profile-colors > label {
    margin: 0;
    min-height: 24px;
  }

  .color {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
  }

  .swatch {
    display: inline-block;
    width: 1rem;
    height: 1rem;
    border-radius: 0.25rem;
    /* A frame in the text's color: the swatch stays visible in forced colors too. */
    border: 1px solid var(--text);
  }

  @media (forced-colors: active) {
    .swatch {
      forced-color-adjust: none;
    }
  }
</style>
