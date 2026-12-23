<script lang="ts">
  import DefaultHint from '../marks/DefaultHint.svelte';
  import { t } from '@/lib/i18n';
  import { privateCloseSetting } from '@/lib/settings';
  import { save } from './save.svelte';
  import { follow } from '../follow';

  /** Offer to keep a private window when it closes. */
  let privateClose = $state(privateCloseSetting.fallback);
  void privateCloseSetting.getValue().then((mode) => (privateClose = mode));
  follow(privateCloseSetting, (mode) => (privateClose = mode));
</script>

<label>
  <input
    type="checkbox"
    checked={privateClose === 'ask'}
    onchange={(event) =>
      save(
        privateCloseSetting.setValue(
          (privateClose = event.currentTarget.checked ? 'ask' : 'discard'),
        ),
      )}
  />
  {t.options.privateAsk}
  <span class="hint">{t.options.privateAskHint}</span>
  <DefaultHint setting="privateClose" />
</label>
