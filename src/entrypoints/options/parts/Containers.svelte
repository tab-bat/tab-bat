<script lang="ts">
  import SettingMark from '../marks/SettingMark.svelte';
  import { t } from '@/lib/i18n';
  import { isFirefox } from '@/lib/platform';
  import { containerOfferAnsweredSetting } from '@/lib/settings';

  /**
   * Firefox: saved tabs open in their container again. The permission is the switch: Firefox
   * wants `cookies` to pass a container to a new tab. Nothing shows in other browsers.
   */
  let containers = $state(false);
  if (isFirefox) {
    void browser.permissions
      .contains({ permissions: ['cookies'] })
      .then((on) => (containers = on))
      // ignore: unknown shows as off; switching it on asks again.
      .catch(() => undefined);
  }
  async function chooseContainers(input: HTMLInputElement) {
    const on = input.checked;
    const done = on
      ? // ignore: refused counts as not granted: the box goes back.
        await browser.permissions.request({ permissions: ['cookies'] }).catch(() => false)
      : // ignore: not given back: tabs keep opening in their containers; the box says so.
        await browser.permissions.remove({ permissions: ['cookies'] }).catch(() => false);
    containers = done ? on : !on;
    input.checked = containers;
    // Answered here: the tree no longer offers it.
    // ignore: not stored: the tree may offer it once more.
    await containerOfferAnsweredSetting.setValue(true).catch(() => undefined);
  }
</script>

{#if isFirefox}
  <label>
    <input
      type="checkbox"
      checked={containers}
      onchange={(event) => void chooseContainers(event.currentTarget)}
    />
    <span>{t.options.containers}<SettingMark keys={[]} /></span>
    <span class="hint">{t.options.containersHint}</span>
  </label>
{/if}
