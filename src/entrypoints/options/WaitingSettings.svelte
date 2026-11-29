<script lang="ts">
  import { settingsTimes } from '@/lib/background/settings-sync';
  import { explainError } from '@/lib/errors';
  import { t } from '@/lib/i18n';
  import type { SettingsAnswer } from '@/lib/messages';
  import { effectivePortableSettings, settingsRefused, settingsWaiting } from '@/lib/settings';
  import {
    refusedOf,
    stillWaiting,
    waitingChanges,
    waitingOf,
    type WaitingChange,
    type WaitingPick,
  } from '@/lib/settings-waiting';
  import Section from './Section.svelte';
  import SettingsChanges from './SettingsChanges.svelte';
  import { when } from './time';

  /**
   * Settings from another device that a sync round did not take in by itself (decision
   * 0013): the same preview and marks as a settings file, then "take over" or "keep mine",
   * per change or all. The background does both, on the state as it is then.
   */
  let changes = $state<WaitingChange[]>([]);
  let message = $state<{ text: string; error?: boolean } | undefined>();
  let busy = $state(false);

  async function load() {
    const waiting = stillWaiting(
      waitingOf(await settingsWaiting.getValue()),
      await effectivePortableSettings(),
      await settingsTimes.getValue(),
      refusedOf(await settingsRefused.getValue()),
    );
    changes = waitingChanges(waiting, await effectivePortableSettings());
  }
  void load();
  // A round brought one, the user changed a setting here, or a choice was made elsewhere.
  settingsWaiting.watch(() => void load());
  settingsTimes.watch(() => void load());

  async function choose(type: 'settings-take' | 'settings-keep', chosen: WaitingChange[]) {
    busy = true;
    message = undefined;
    try {
      const picks: WaitingPick[] = chosen.map((change) => ({ key: change.key, t: change.at }));
      const reply = (await browser.runtime.sendMessage({ type, picks })) as
        SettingsAnswer<number> | undefined;
      if (!reply) throw new Error(t.options.syncNotRunning);
      if (!reply.ok) throw new Error(reply.error);
      // What the background did, not what was asked: a change may no longer wait.
      message = {
        text:
          type === 'settings-take'
            ? t.options.waitingTaken(reply.value)
            : t.options.waitingKept(reply.value),
      };
      await load();
    } catch (error) {
      message = { text: explainError(error), error: true };
    } finally {
      busy = false;
    }
  }
</script>

{#if changes.length > 0 || message}
  <Section
    id="transfer-waiting"
    level={3}
    title={t.options.waitingTitle}
    initiallyOpen
    status={changes.length > 0 ? { text: String(changes.length) } : undefined}
  >
    {#if changes.length > 0}
      <p class="intro">{t.options.waitingIntro}</p>
      <SettingsChanges {changes}>
        {#snippet extra(change)}
          <span class="hint">
            {change.device
              ? t.options.waitingFromDevice(change.device, when(change.at))
              : t.options.waitingFrom(when(change.at))}
          </span>
          <span class="buttons">
            <button
              class="btn"
              type="button"
              disabled={busy}
              aria-label={t.options.waitingTakeOne(change.key)}
              onclick={() => void choose('settings-take', [change])}
            >
              {t.options.waitingTake}
            </button>
            <button
              class="btn"
              type="button"
              disabled={busy}
              aria-label={t.options.waitingKeepOne(change.key)}
              onclick={() => void choose('settings-keep', [change])}
            >
              {t.options.waitingKeep}
            </button>
          </span>
        {/snippet}
      </SettingsChanges>
      {#if changes.length > 1}
        <div class="buttons all">
          <button
            class="btn"
            type="button"
            disabled={busy}
            onclick={() => void choose('settings-take', changes)}
          >
            {t.options.waitingTakeAll}
          </button>
          <button
            class="btn"
            type="button"
            disabled={busy}
            onclick={() => void choose('settings-keep', changes)}
          >
            {t.options.waitingKeepAll}
          </button>
        </div>
      {/if}
    {/if}
    {#if message}
      <p class="message" class:error={message.error} role="status">{message.text}</p>
    {/if}
  </Section>
{/if}

<style>
  .intro {
    margin: 0 0 0.6rem;
  }

  .hint {
    display: block;
    font-size: 0.9em;
  }

  .buttons {
    display: inline-flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    margin: 0.25rem 0;
  }

  .buttons.all {
    display: flex;
    margin-top: 0.75rem;
  }

  .message.error {
    color: var(--danger);
  }
</style>
