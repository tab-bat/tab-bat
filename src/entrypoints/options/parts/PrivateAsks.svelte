<script lang="ts">
  import DefaultHint from '../marks/DefaultHint.svelte';
  import { t } from '@/lib/i18n';
  import { privateLeaveNoAskSetting, privateMoveNoAskSetting } from '@/lib/settings';
  import { save } from './save.svelte';
  import { follow } from '../follow';

  /**
   * The questions when a window goes between private and normal, and when entries leave a
   * private list: "Understood, don't ask again" can be taken back here.
   */
  let privateMoveNoAsk = $state(false);
  void privateMoveNoAskSetting.getValue().then((value) => (privateMoveNoAsk = value));
  follow(privateMoveNoAskSetting, (value) => (privateMoveNoAsk = value));
  let privateLeaveNoAsk = $state(false);
  void privateLeaveNoAskSetting.getValue().then((value) => (privateLeaveNoAsk = value));
  follow(privateLeaveNoAskSetting, (value) => (privateLeaveNoAsk = value));
</script>

<label>
  <input
    type="checkbox"
    checked={!privateMoveNoAsk}
    onchange={(event) =>
      save(privateMoveNoAskSetting.setValue((privateMoveNoAsk = !event.currentTarget.checked)))}
  />
  {t.options.privateMoveAsk}
  <span class="hint">{t.options.privateMoveAskHint}</span>
  <DefaultHint setting="privateMoveAsk" />
</label>
<label>
  <input
    type="checkbox"
    checked={!privateLeaveNoAsk}
    onchange={(event) =>
      save(privateLeaveNoAskSetting.setValue((privateLeaveNoAsk = !event.currentTarget.checked)))}
  />
  {t.options.privateLeaveAsk}
  <span class="hint">{t.options.privateLeaveAskHint}</span>
  <DefaultHint setting="privateLeaveAsk" />
</label>
