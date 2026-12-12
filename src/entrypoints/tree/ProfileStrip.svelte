<script lang="ts">
  import { t } from '@/lib/i18n';
  import type { ShownProfile } from '@/lib/profile';
  import { followProfile } from '@/lib/profile-page';

  /**
   * This profile's name on a strip in its color, at the top of the Tab-Bat window and the
   * side panel; nothing while it is not shown. The pair of colors follows the theme's light
   * or dark base, each with the text on it at 4.5:1 or more (`profile.test.ts`).
   */
  let profile = $state<ShownProfile | undefined>();
  $effect(() => followProfile((shown) => (profile = shown)));
</script>

{#if profile}
  <div
    class="profile"
    style:--profile-light={profile.color.light.fill}
    style:--profile-on-light={profile.color.light.on}
    style:--profile-dark={profile.color.dark.fill}
    style:--profile-on-dark={profile.color.dark.on}
  >
    <span class="sr-only">{t.tree.profileLabel}</span>{profile.name}
  </div>
{/if}

<style>
  .profile {
    padding: 0.15rem 0.75rem;
    background: var(--profile-light);
    color: var(--profile-on-light);
    font-size: 0.85em;
    font-weight: 600;
    line-height: 1.3;
    overflow-wrap: anywhere;
  }

  :global(:root[data-theme='dark']) .profile {
    background: var(--profile-dark);
    color: var(--profile-on-dark);
  }

  /* The system's colors replace the strip's: a line keeps it apart from the toolbar. */
  @media (forced-colors: active) {
    .profile {
      border-bottom: 1px solid CanvasText;
    }
  }
</style>
