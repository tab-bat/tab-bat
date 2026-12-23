<script lang="ts">
  import DefaultHint from '../marks/DefaultHint.svelte';
  import { t } from '@/lib/i18n';
  import { LANGUAGE_NAMES, LOCALES, localeFor, uiLanguage } from '@/lib/i18n/locale';
  import { languageSetting, type LanguageChoice } from '@/lib/settings';
  import { save } from './save.svelte';
  import { follow } from '../follow';

  const browserLocale = localeFor(uiLanguage());
  let language = $state<LanguageChoice>(languageSetting.fallback);
  void languageSetting.getValue().then((choice) => (language = choice));
  // Set back elsewhere (a reset of the section): the page follows.
  follow(languageSetting, (choice) => (language = choice));
</script>

<label class="field">
  {t.options.language}
  <select
    value={language}
    onchange={(event) =>
      save(languageSetting.setValue(event.currentTarget.value as LanguageChoice))}
  >
    <option value="browser">
      {t.options.languageBrowser(LANGUAGE_NAMES[browserLocale])}
    </option>
    {#each LOCALES as code (code)}
      <option value={code}>{LANGUAGE_NAMES[code]}</option>
    {/each}
  </select>
  <span class="hint">{t.options.languageHint}</span>
  <DefaultHint
    setting="language"
    label={() => t.options.languageBrowser(LANGUAGE_NAMES[browserLocale])}
  />
</label>
