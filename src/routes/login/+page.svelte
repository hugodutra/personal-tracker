<script lang="ts">
  import { goto } from '$app/navigation';
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import type { PathnameWithSearchOrHash } from '$app/types';
  import { APP_NAME } from '#lib/app.ts';
  import { authClient } from '#lib/auth-client.ts';
  import { sanitizeRedirectTarget } from '#lib/sanitize-redirect.ts';

  let email = $state('');
  let password = $state('');
  let isSubmitting = $state(false);
  let errorMessage = $state('');

  const sessionExpiredNotice = $derived(page.url.searchParams.get('reason') === 'unauthorized');

  async function handleSubmit(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    if (isSubmitting) return;

    errorMessage = '';
    isSubmitting = true;

    try {
      const result = await authClient.signIn.email({
        email: email.trim(),
        password
      });

      if (result.error) {
        errorMessage =
          result.error.status === 429
            ? 'Too many sign-in attempts. Wait a moment and try again.'
            : 'Email or password is incorrect.';
        return;
      }

      const safeTarget = sanitizeRedirectTarget(page.url.searchParams.get('next'));
      const destination =
        safeTarget === '/' ? resolve('/') : resolve(safeTarget as PathnameWithSearchOrHash);

      await goto(destination, { invalidateAll: true });
    } catch {
      errorMessage = 'Unable to reach the server. Check your connection and try again.';
    } finally {
      isSubmitting = false;
    }
  }
</script>

<svelte:head>
  <title>Sign in — {APP_NAME}</title>
</svelte:head>

<main class="shell">
  <section class="card" aria-labelledby="login-title">
    <header class="header">
      <p class="eyebrow">{APP_NAME}</p>
      <h1 id="login-title" class="title">Sign in</h1>
      <p class="subtitle">Personal training and metrics logbook.</p>
    </header>

    {#if sessionExpiredNotice}
      <p class="notice" role="status">
        Your session expired. Sign in to resume syncing — any entries saved on this device are
        intact.
      </p>
    {/if}

    {#if errorMessage}
      <p id="login-error" class="error-alert" role="alert">
        {errorMessage}
      </p>
    {/if}

    <form class="form" onsubmit={handleSubmit}>
      <div class="field">
        <label class="label" for="login-email">Email</label>
        <input
          id="login-email"
          name="email"
          type="email"
          class="input"
          autocomplete="email"
          inputmode="email"
          required
          bind:value={email}
          disabled={isSubmitting}
          aria-invalid={errorMessage ? 'true' : undefined}
          aria-describedby={errorMessage ? 'login-error' : undefined}
        />
      </div>

      <div class="field">
        <label class="label" for="login-password">Password</label>
        <input
          id="login-password"
          name="password"
          type="password"
          class="input"
          autocomplete="current-password"
          required
          bind:value={password}
          disabled={isSubmitting}
          aria-invalid={errorMessage ? 'true' : undefined}
          aria-describedby={errorMessage ? 'login-error' : undefined}
        />
      </div>

      <button type="submit" class="submit-button" disabled={isSubmitting}>
        {isSubmitting ? 'Signing in…' : 'Sign in'}
      </button>
    </form>
  </section>
</main>

<style lang="scss">
  @use './login.scss';
</style>
