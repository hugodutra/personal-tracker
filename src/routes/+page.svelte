<script lang="ts">
  import { goto } from '$app/navigation';
  import { resolve } from '$app/paths';
  import { APP_MOTTO, APP_NAME } from '#lib/app.ts';
  import { authClient } from '#lib/auth-client.ts';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
  let isSigningOut = $state(false);
  let signOutError = $state('');

  async function handleSignOut(): Promise<void> {
    if (isSigningOut) return;

    signOutError = '';
    isSigningOut = true;

    try {
      const result = await authClient.signOut();
      if (result.error) {
        signOutError = 'Unable to sign out right now. Please try again.';
        isSigningOut = false;
        return;
      }
      await goto(resolve('/login'), { invalidateAll: true });
    } catch {
      signOutError = 'Unable to reach the server. Please try again.';
      isSigningOut = false;
    }
  }
</script>

<svelte:head>
  <title>{APP_NAME}</title>
</svelte:head>

<main class="shell">
  <section class="card" aria-labelledby="shell-eyebrow">
    <p id="shell-eyebrow" class="eyebrow">Personal logbook</p>
    <h1 id="app-title" class="title">{APP_NAME}</h1>
    <p class="motto">{APP_MOTTO}</p>

    <div class="account-bar">
      <div class="account-info">
        <span class="badge mono-num">Signed in</span>
        {#if data.user?.email}
          <span class="account-email mono-num">{data.user.email}</span>
        {/if}
      </div>

      <button type="button" class="sign-out-button" disabled={isSigningOut} onclick={handleSignOut}>
        {isSigningOut ? 'Signing out…' : 'Sign out'}
      </button>
    </div>

    {#if signOutError}
      <p class="error-alert" role="alert">{signOutError}</p>
    {/if}
  </section>
</main>

<style lang="scss">
  @use '../styles/variables' as *;

  .shell {
    min-height: 100dvh;
    display: grid;
    place-items: center;
    padding: var(--space-page-margin);
  }

  .card {
    width: 100%;
    max-width: 520px;
    padding: var(--space-gutter-xl);
    background-color: var(--color-surface-container-lowest);
    border: 1px solid var(--color-outline-variant);
    border-radius: var(--radius-xl);
    box-shadow: var(--shadow-card);
    display: grid;
    gap: var(--space-gutter-md);
  }

  .eyebrow {
    font-family: var(--font-label);
    font-size: var(--text-label-md-size);
    font-weight: var(--text-label-md-weight);
    line-height: var(--text-label-md-leading);
    letter-spacing: var(--text-label-md-tracking);
    color: var(--color-primary);
  }

  .title {
    font-family: var(--font-display);
    font-size: var(--text-display-lg-mobile-size);
    font-weight: var(--text-display-lg-mobile-weight);
    line-height: var(--text-display-lg-mobile-leading);
    letter-spacing: var(--text-display-lg-mobile-tracking);
    color: var(--color-on-surface);

    @media (min-width: $bp-tablet) {
      font-size: var(--text-display-lg-size);
      line-height: var(--text-display-lg-leading);
      letter-spacing: var(--text-display-lg-tracking);
    }
  }

  .motto {
    font-size: var(--text-body-lg-size);
    line-height: var(--text-body-lg-leading);
    color: var(--color-on-surface-variant);
  }

  .account-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-gutter-md);
    padding-top: var(--space-gutter-md);
    border-top: 1px solid var(--color-outline-variant);
  }

  .account-info {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-gutter-sm);
    min-width: 0;
  }

  .account-email {
    font-size: var(--text-mono-md-size);
    line-height: var(--text-mono-md-leading);
    color: var(--color-on-surface-variant);
    word-break: break-all;
  }

  .badge {
    display: inline-flex;
    align-items: center;
    padding: var(--space-gutter-xs) var(--space-gutter-sm);
    border-radius: var(--radius-full);
    background-color: var(--color-surface-variant);
    color: var(--color-primary);
    font-size: var(--text-mono-sm-size);
    line-height: var(--text-mono-sm-leading);
  }

  .sign-out-button {
    min-height: $touch-target-min;
    padding: var(--space-gutter-sm) var(--space-gutter-lg);
    border: 1px solid var(--color-outline-variant);
    border-radius: var(--radius-md);
    background-color: var(--color-surface-container-low);
    color: var(--color-on-surface);
    font-family: var(--font-label);
    font-size: var(--text-label-lg-size);
    font-weight: var(--text-label-lg-weight);
    line-height: var(--text-label-lg-leading);
    letter-spacing: var(--text-label-lg-tracking);
    cursor: pointer;
    transition:
      background-color var(--motion-state-change-duration) var(--motion-state-change-easing),
      border-color var(--motion-state-change-duration) var(--motion-state-change-easing);

    &:hover:not(:disabled) {
      background-color: var(--color-surface-container);
      border-color: var(--color-outline);
    }

    &:focus-visible {
      outline: 2px solid var(--color-primary);
      outline-offset: 2px;
    }

    &:disabled {
      opacity: 0.65;
      cursor: not-allowed;
    }
  }

  .error-alert {
    padding: var(--space-gutter-md);
    border-radius: var(--radius-md);
    background-color: var(--color-error-container);
    color: var(--color-on-error-container);
    border: 1px solid var(--color-error);
    font-size: var(--text-body-md-size);
    line-height: var(--text-body-md-leading);
  }
</style>
