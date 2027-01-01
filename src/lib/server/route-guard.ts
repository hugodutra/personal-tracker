export { sanitizeRedirectTarget } from '#lib/sanitize-redirect.ts';

const EXACT_PUBLIC_ASSET_OR_HEALTH_PATHS = new Set([
  '/api/health',
  '/manifest.webmanifest',
  '/sw.js',
  '/registerSW.js',
  '/favicon.ico',
  '/apple-touch-icon.png',
  '/robots.txt'
]);

const WORKBOX_BUNDLE_PATTERN = /^\/workbox-[a-zA-Z0-9._-]+\.js$/;

/**
 * Segment-boundary and exact matches for paths that must never trigger a
 * Better Auth `getSession` SQLite query (health probe, static/PWA assets).
 */
export function isPublicAssetOrHealth(pathname: string): boolean {
  if (EXACT_PUBLIC_ASSET_OR_HEALTH_PATHS.has(pathname)) {
    return true;
  }

  if (pathname.startsWith('/icons/') && !pathname.split('/').includes('..')) {
    return true;
  }

  return WORKBOX_BUNDLE_PATTERN.test(pathname);
}

/**
 * Exact `/api/auth` or `/api/auth/*` segment-boundary match (rejects `/api/auth-fake`).
 */
export function isAuthEndpoint(pathname: string): boolean {
  return pathname === '/api/auth' || pathname.startsWith('/api/auth/');
}

/**
 * Full public route allowlist: `/login`, public static/PWA assets & health, and auth endpoints.
 */
export function isPublicRoute(pathname: string): boolean {
  return pathname === '/login' || isPublicAssetOrHealth(pathname) || isAuthEndpoint(pathname);
}

export const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'DENY'
} as const;

/**
 * Attaches baseline security headers to every response, safely cloning
 * immutable responses (such as `Response.redirect`) when direct mutation throws.
 */
export function applySecurityHeaders(response: Response): Response {
  try {
    for (const [key, value] of Object.entries(SECURITY_HEADERS)) {
      response.headers.set(key, value);
    }
    return response;
  } catch {
    const headers = new Headers(response.headers);
    for (const [key, value] of Object.entries(SECURITY_HEADERS)) {
      headers.set(key, value);
    }
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers
    });
  }
}
