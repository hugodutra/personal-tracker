import fs from 'node:fs';
import path from 'node:path';
import { isRedirect, type RequestEvent } from '@sveltejs/kit';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAuth, type AppAuth } from '#lib/server/auth-config.ts';
import * as authModule from '#lib/server/auth.ts';
import {
  createDb,
  resetDb,
  runMigrations,
  setDbForTesting,
  type DbHandle
} from '#lib/server/db/index.ts';
import { seedInitialUser } from '#lib/server/seed-user.ts';
import {
  applySecurityHeaders,
  isAuthEndpoint,
  isPublicAssetOrHealth,
  isPublicRoute,
  sanitizeRedirectTarget,
  SECURITY_HEADERS
} from '#lib/server/route-guard.ts';
import { handle } from '../../../src/hooks.server.ts';

const VALID_TEST_SECRET = 'test-secret-0123456789abcdef0123456789abcdef';
const TEST_BASE_URL = 'http://localhost:3000';

function openMigratedDb(): DbHandle {
  const handle = createDb(':memory:');
  setDbForTesting(handle);
  runMigrations(handle.db);
  return handle;
}

function createTestAuth(db: DbHandle['db']): AppAuth {
  return createAuth(db, {
    secret: VALID_TEST_SECRET,
    baseURL: TEST_BASE_URL,
    allowSignUp: false,
    rateLimitEnabled: false
  });
}

function makeEvent(urlPath: string, init?: RequestInit): RequestEvent {
  const url = new URL(urlPath, TEST_BASE_URL);
  const request = new Request(url, init);
  return {
    url,
    request,
    locals: { user: null, session: null }
  } as unknown as RequestEvent;
}

function expectSecurityHeaders(response: Response): void {
  expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
  expect(response.headers.get('Referrer-Policy')).toBe('strict-origin-when-cross-origin');
  expect(response.headers.get('X-Frame-Options')).toBe('DENY');
}

async function catchRedirect(
  result: Response | Promise<Response>
): Promise<{ status: number; location: string }> {
  try {
    await result;
    throw new Error('Expected redirect to be thrown, but request resolved normally');
  } catch (error) {
    if (isRedirect(error)) {
      return { status: error.status, location: error.location };
    }
    throw error;
  }
}

async function signInAndExtractCookie(auth: AppAuth, db: DbHandle['db']): Promise<string> {
  await seedInitialUser(
    db,
    {
      email: 'owner@example.com',
      password: 'correct-horse-battery-staple',
      name: 'Owner User'
    },
    {
      secret: VALID_TEST_SECRET,
      baseURL: TEST_BASE_URL
    }
  );

  const signInResponse = await auth.handler(
    new Request(`${TEST_BASE_URL}/api/auth/sign-in/email`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: TEST_BASE_URL
      },
      body: JSON.stringify({
        email: 'owner@example.com',
        password: 'correct-horse-battery-staple'
      })
    })
  );
  expect(signInResponse.status).toBe(200);

  const setCookie = signInResponse.headers.get('set-cookie');
  expect(setCookie).toBeTruthy();
  return setCookie!.split(';', 1)[0];
}

describe('isPublicAssetOrHealth', () => {
  it('matches exact public health and PWA asset paths', () => {
    const allowed = [
      '/api/health',
      '/manifest.webmanifest',
      '/sw.js',
      '/registerSW.js',
      '/favicon.ico',
      '/apple-touch-icon.png',
      '/robots.txt'
    ];

    for (const pathname of allowed) {
      expect(isPublicAssetOrHealth(pathname)).toBe(true);
    }
  });

  it('matches /icons/* segment prefix and safe workbox-*.js bundles', () => {
    expect(isPublicAssetOrHealth('/icons/icon-192.png')).toBe(true);
    expect(isPublicAssetOrHealth('/icons/nested/maskable-512.png')).toBe(true);
    expect(isPublicAssetOrHealth('/workbox-abc123.js')).toBe(true);
    expect(isPublicAssetOrHealth('/workbox-7.3.0_prod.js')).toBe(true);
  });

  it('rejects lookalike prefixes, traversal paths, and non-asset routes', () => {
    const rejected = [
      '/api/healthcheck',
      '/api/health/extra',
      '/icons',
      '/icons-evil/a.png',
      '/icons/../api/sync',
      '/workbox-.js',
      '/workbox-foo/bar.js',
      '/workbox-foo.js.map',
      '/login',
      '/api/auth',
      '/api/sync',
      '/'
    ];

    for (const pathname of rejected) {
      expect(isPublicAssetOrHealth(pathname)).toBe(false);
    }
  });
});

describe('isAuthEndpoint', () => {
  it('matches /api/auth and /api/auth/*', () => {
    expect(isAuthEndpoint('/api/auth')).toBe(true);
    expect(isAuthEndpoint('/api/auth/sign-in/email')).toBe(true);
    expect(isAuthEndpoint('/api/auth/sign-out')).toBe(true);
    expect(isAuthEndpoint('/api/auth/get-session')).toBe(true);
  });

  it('rejects prefix lookalikes and unrelated paths', () => {
    expect(isAuthEndpoint('/api/auth-fake')).toBe(false);
    expect(isAuthEndpoint('/api/authentication')).toBe(false);
    expect(isAuthEndpoint('/api/health')).toBe(false);
    expect(isAuthEndpoint('/login')).toBe(false);
  });
});

describe('isPublicRoute', () => {
  it('allows /login, public assets/health, and auth endpoints', () => {
    expect(isPublicRoute('/login')).toBe(true);
    expect(isPublicRoute('/api/health')).toBe(true);
    expect(isPublicRoute('/icons/icon-192.png')).toBe(true);
    expect(isPublicRoute('/api/auth/sign-in/email')).toBe(true);
  });

  it('rejects lookalikes and protected routes', () => {
    const protectedPaths = [
      '/login-evil',
      '/login/extra',
      '/api/auth-fake',
      '/api/healthcheck',
      '/icons-evil/a.png',
      '/api/sync',
      '/'
    ];

    for (const pathname of protectedPaths) {
      expect(isPublicRoute(pathname)).toBe(false);
    }
  });
});

describe('sanitizeRedirectTarget', () => {
  it('returns valid internal relative paths with query strings and hashes unchanged', () => {
    expect(sanitizeRedirectTarget('/')).toBe('/');
    expect(sanitizeRedirectTarget('/workouts?day=1')).toBe('/workouts?day=1');
    expect(sanitizeRedirectTarget('/metrics/weight?range=6m#chart')).toBe(
      '/metrics/weight?range=6m#chart'
    );
    expect(sanitizeRedirectTarget('/sessions?note=hello%20world')).toBe(
      '/sessions?note=hello%20world'
    );
    expect(sanitizeRedirectTarget('/workouts:am')).toBe('/workouts:am');
  });

  it('rejects null, empty, protocol-relative, and backslash targets', () => {
    expect(sanitizeRedirectTarget(null)).toBe('/');
    expect(sanitizeRedirectTarget('')).toBe('/');
    expect(sanitizeRedirectTarget('//evil.com')).toBe('/');
    expect(sanitizeRedirectTarget('//evil.com/path')).toBe('/');
    expect(sanitizeRedirectTarget('/\\evil.com')).toBe('/');
    expect(sanitizeRedirectTarget('/workouts\\evil')).toBe('/');
  });

  it('rejects scheme prefixes and encoded bypasses', () => {
    expect(sanitizeRedirectTarget('javascript:alert(1)')).toBe('/');
    expect(sanitizeRedirectTarget('JAVASCRIPT:alert(1)')).toBe('/');
    expect(sanitizeRedirectTarget('data:text/html,hi')).toBe('/');
    expect(sanitizeRedirectTarget('vbscript:x')).toBe('/');
    expect(sanitizeRedirectTarget('https://evil.com')).toBe('/');
    expect(sanitizeRedirectTarget('/%2f%2fevil.com')).toBe('/');
    expect(sanitizeRedirectTarget('/%2F%2Fevil.com')).toBe('/');
    expect(sanitizeRedirectTarget('/%252f%252fevil.com')).toBe('/');
    expect(sanitizeRedirectTarget('/%5cevil.com')).toBe('/');
    expect(sanitizeRedirectTarget('/%2e%2e/secret')).toBe('/');
    expect(sanitizeRedirectTarget('/../secret')).toBe('/');
    expect(sanitizeRedirectTarget('/workouts/../secret')).toBe('/');
  });

  it('rejects control characters, malformed percent-encoding, and /login self-loops', () => {
    expect(sanitizeRedirectTarget('/%E0%A4%A')).toBe('/');
    expect(sanitizeRedirectTarget('/workouts\r\nX-Injected: 1')).toBe('/');
    expect(sanitizeRedirectTarget('/%0d%0aSet-Cookie: a=1')).toBe('/');
    expect(sanitizeRedirectTarget('/workouts\x00')).toBe('/');
    expect(sanitizeRedirectTarget('/login')).toBe('/');
    expect(sanitizeRedirectTarget('/login?foo=1')).toBe('/');
    expect(sanitizeRedirectTarget('/login#top')).toBe('/');
    expect(sanitizeRedirectTarget('/login/')).toBe('/');
    expect(sanitizeRedirectTarget('/./login')).toBe('/');
  });
});

describe('applySecurityHeaders', () => {
  it('attaches baseline security headers to mutable responses', () => {
    expect(SECURITY_HEADERS).toEqual({
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'X-Frame-Options': 'DENY'
    });

    const response = applySecurityHeaders(new Response('ok'));
    expectSecurityHeaders(response);
  });

  it('clones immutable responses to attach security headers safely', async () => {
    const immutable = Response.redirect(`${TEST_BASE_URL}/login`, 303);
    const secured = applySecurityHeaders(immutable);

    expect(secured.status).toBe(303);
    expect(secured.headers.get('location')).toBe(`${TEST_BASE_URL}/login`);
    expectSecurityHeaders(secured);
    expect(await secured.text()).toBe('');
  });
});

describe('hooks.server.ts handle', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    authModule.resetAuthForTesting();
    resetDb();
  });

  it('short-circuits /api/health and public PWA assets before any getSession query and attaches security headers', async () => {
    const { db } = openMigratedDb();
    const auth = createTestAuth(db);
    const getAuthSpy = vi.spyOn(authModule, 'getAuth').mockReturnValue(auth);
    const getSessionSpy = vi.spyOn(auth.api, 'getSession');

    for (const pathname of [
      '/api/health',
      '/manifest.webmanifest',
      '/icons/icon-192.png',
      '/workbox-abc.js'
    ]) {
      const event = makeEvent(pathname);
      const resolve = vi.fn(() => Promise.resolve(new Response('ok', { status: 200 })));

      const response = await handle({ event, resolve });

      expect(response.status).toBe(200);
      expect(event.locals).toEqual({ user: null, session: null });
      expect(resolve).toHaveBeenCalledTimes(1);
      expectSecurityHeaders(response);
    }

    expect(getAuthSpy).not.toHaveBeenCalled();
    expect(getSessionSpy).not.toHaveBeenCalled();
    expect(fs.existsSync(path.resolve('data', 'app.db'))).toBe(false);
  });

  it('delegates /api/auth/* directly to Better Auth without calling getSession and attaches security headers', async () => {
    const { db } = openMigratedDb();
    const auth = createTestAuth(db);
    vi.spyOn(authModule, 'getAuth').mockReturnValue(auth);
    const getSessionSpy = vi.spyOn(auth.api, 'getSession');

    const event = makeEvent('/api/auth/sign-up/email', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: TEST_BASE_URL
      },
      body: JSON.stringify({
        name: 'Blocked User',
        email: 'blocked@example.com',
        password: 'super-secure-password-123'
      })
    });
    const resolve = vi.fn(() => Promise.resolve(new Response('unexpected', { status: 500 })));

    const response = await handle({ event, resolve });

    expect(response.status).toBe(400);
    expect(event.locals).toEqual({ user: null, session: null });
    expect(resolve).not.toHaveBeenCalled();
    expect(getSessionSpy).not.toHaveBeenCalled();
    expectSecurityHeaders(response);
  });

  it('returns 401 JSON with Cache-Control: no-store and security headers for unauthenticated /api/* requests', async () => {
    const { db } = openMigratedDb();
    const auth = createTestAuth(db);
    vi.spyOn(authModule, 'getAuth').mockReturnValue(auth);

    for (const pathname of ['/api/sync', '/api', '/api/auth-fake', '/api/healthcheck']) {
      const event = makeEvent(pathname);
      const resolve = vi.fn(() => Promise.resolve(new Response('should not resolve')));

      const response = await handle({ event, resolve });

      expect(response.status).toBe(401);
      expect(response.headers.get('Cache-Control')).toBe('no-store');
      expect(await response.json()).toEqual({ error: 'Unauthorized' });
      expect(resolve).not.toHaveBeenCalled();
      expectSecurityHeaders(response);
    }
  });

  it('redirects unauthenticated page requests with 303 to /login (preserving ?next for non-root paths)', async () => {
    const { db } = openMigratedDb();
    const auth = createTestAuth(db);
    vi.spyOn(authModule, 'getAuth').mockReturnValue(auth);
    const resolve = vi.fn(() => Promise.resolve(new Response('should not resolve')));

    const rootRedirect = await catchRedirect(handle({ event: makeEvent('/'), resolve }));
    expect(rootRedirect).toEqual({ status: 303, location: '/login' });

    const deepRedirect = await catchRedirect(
      handle({ event: makeEvent('/workouts?a=1'), resolve })
    );
    expect(deepRedirect).toEqual({
      status: 303,
      location: '/login?next=%2Fworkouts%3Fa%3D1'
    });

    const lookalikeRedirect = await catchRedirect(
      handle({ event: makeEvent('/login-evil'), resolve })
    );
    expect(lookalikeRedirect).toEqual({
      status: 303,
      location: '/login?next=%2Flogin-evil'
    });

    expect(resolve).not.toHaveBeenCalled();
  });

  it('allows unauthenticated /login and attaches security headers', async () => {
    const { db } = openMigratedDb();
    const auth = createTestAuth(db);
    vi.spyOn(authModule, 'getAuth').mockReturnValue(auth);

    const event = makeEvent('/login');
    const resolve = vi.fn(() => Promise.resolve(new Response('login page', { status: 200 })));

    const response = await handle({ event, resolve });

    expect(response.status).toBe(200);
    expect(event.locals).toEqual({ user: null, session: null });
    expect(resolve).toHaveBeenCalledTimes(1);
    expectSecurityHeaders(response);
  });

  it('redirects authenticated /login requests to sanitized ?next= or /', async () => {
    const { db } = openMigratedDb();
    const auth = createTestAuth(db);
    vi.spyOn(authModule, 'getAuth').mockReturnValue(auth);
    const cookie = await signInAndExtractCookie(auth, db);
    const resolve = vi.fn(() => Promise.resolve(new Response('should not resolve')));

    const defaultRedirect = await catchRedirect(
      handle({ event: makeEvent('/login', { headers: { cookie } }), resolve })
    );
    expect(defaultRedirect).toEqual({ status: 303, location: '/' });

    const safeNextRedirect = await catchRedirect(
      handle({
        event: makeEvent('/login?next=%2Fworkouts%3Fday%3D1', { headers: { cookie } }),
        resolve
      })
    );
    expect(safeNextRedirect).toEqual({ status: 303, location: '/workouts?day=1' });

    const unsafeNextRedirect = await catchRedirect(
      handle({
        event: makeEvent('/login?next=%2F%2Fevil.com', { headers: { cookie } }),
        resolve
      })
    );
    expect(unsafeNextRedirect).toEqual({ status: 303, location: '/' });

    expect(resolve).not.toHaveBeenCalled();
  });

  it('populates event.locals and resolves authenticated protected routes with security headers', async () => {
    const { db } = openMigratedDb();
    const auth = createTestAuth(db);
    vi.spyOn(authModule, 'getAuth').mockReturnValue(auth);
    const cookie = await signInAndExtractCookie(auth, db);

    const event = makeEvent('/api/sync', { headers: { cookie } });
    const resolve = vi.fn(() => Promise.resolve(new Response('synced', { status: 200 })));

    const response = await handle({ event, resolve });

    expect(response.status).toBe(200);
    expect(event.locals.user?.email).toBe('owner@example.com');
    expect(event.locals.session?.userId).toBe(event.locals.user?.id);
    expect(resolve).toHaveBeenCalledTimes(1);
    expectSecurityHeaders(response);
  });
});
