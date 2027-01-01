import { building } from '$app/env';
import { json, redirect } from '@sveltejs/kit';
import type { Handle } from '@sveltejs/kit/hooks';
import { svelteKitHandler } from 'better-auth/svelte-kit';
import { getAuth } from '#lib/server/auth.ts';
import {
  applySecurityHeaders,
  isAuthEndpoint,
  isPublicAssetOrHealth,
  sanitizeRedirectTarget
} from '#lib/server/route-guard.ts';

export const handle: Handle = async ({ event, resolve }) => {
  if (building) {
    return applySecurityHeaders(
      await svelteKitHandler({ event, resolve, auth: getAuth(), building })
    );
  }

  const { pathname } = event.url;

  // 1. Public static/PWA assets & /api/health: short-circuit before any getSession SQLite query.
  if (isPublicAssetOrHealth(pathname)) {
    event.locals.user = null;
    event.locals.session = null;
    return applySecurityHeaders(await resolve(event));
  }

  const auth = getAuth();

  // 2. Better Auth endpoints: delegate directly to svelteKitHandler.
  if (isAuthEndpoint(pathname)) {
    event.locals.user = null;
    event.locals.session = null;
    return applySecurityHeaders(await svelteKitHandler({ event, resolve, auth, building }));
  }

  // 3. Session resolution.
  const sessionData = await auth.api.getSession({ headers: event.request.headers });
  event.locals.user = sessionData?.user ?? null;
  event.locals.session = sessionData?.session ?? null;

  // 4. /login route: bounce already-authenticated users to their sanitized target.
  if (pathname === '/login') {
    if (event.locals.user && event.locals.session) {
      redirect(303, sanitizeRedirectTarget(event.url.searchParams.get('next')));
    }
    return applySecurityHeaders(await resolve(event));
  }

  // 5. Protected routes (unauthenticated).
  if (!event.locals.user || !event.locals.session) {
    if (pathname === '/api' || pathname.startsWith('/api/')) {
      return applySecurityHeaders(
        json(
          { error: 'Unauthorized' },
          {
            status: 401,
            headers: { 'Cache-Control': 'no-store' }
          }
        )
      );
    }

    const loginTarget =
      pathname === '/'
        ? '/login'
        : `/login?next=${encodeURIComponent(pathname + event.url.search)}`;
    redirect(303, loginTarget);
  }

  // 6. Authenticated protected routes.
  return applySecurityHeaders(await resolve(event));
};
