// Pure Node/TypeScript Better Auth factory.
//
// Deliberately imports no `$app/*` SvelteKit virtual modules so CLI scripts
// (e.g., user provisioning) and Vitest unit tests can import and invoke it directly.
import { betterAuth, type BetterAuthPlugin } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { schema } from './db/schema.ts';

const MIN_SECRET_LENGTH = 32;
const DEFAULT_BASE_URL = 'http://localhost:3000';

/** Better Auth's built-in fallback default secrets that must never be accepted. */
const FORBIDDEN_DEFAULT_SECRETS = new Set([
  'better-auth-secret-123456789',
  'better-auth-secret-12345678901234567890'
]);

/** 60-day sliding session lifetime in seconds (5,184,000s). */
export const SESSION_EXPIRES_IN_SECONDS = 60 * 60 * 24 * 60;

/** 24-hour session refresh cadence in seconds (86,400s). */
export const SESSION_UPDATE_AGE_SECONDS = 60 * 60 * 24;

export interface CreateAuthOptions {
  allowSignUp?: boolean;
  rateLimitEnabled?: boolean;
  baseURL?: string;
  secret?: string;
  plugins?: BetterAuthPlugin[];
}

/**
 * Validates and returns the Better Auth signing secret.
 *
 * Rejects empty values, secrets shorter than 32 characters, `replace-with-*`
 * placeholders, and Better Auth's known fallback default strings.
 */
export function resolveAuthSecret(secret?: string): string {
  const resolved = (secret ?? process.env.BETTER_AUTH_SECRET ?? '').trim();

  if (!resolved) {
    throw new Error('BETTER_AUTH_SECRET is required and must be at least 32 characters long.');
  }

  if (resolved.length < MIN_SECRET_LENGTH) {
    throw new Error(`BETTER_AUTH_SECRET must be at least ${MIN_SECRET_LENGTH} characters long.`);
  }

  if (resolved.toLowerCase().startsWith('replace-with-')) {
    throw new Error('BETTER_AUTH_SECRET must not use a "replace-with-*" placeholder value.');
  }

  if (FORBIDDEN_DEFAULT_SECRETS.has(resolved)) {
    throw new Error('BETTER_AUTH_SECRET must not use Better Auth default fallback secret.');
  }

  return resolved;
}

function firstNonEmpty(...values: Array<string | undefined>): string | undefined {
  for (const value of values) {
    const trimmed = value?.trim();
    if (trimmed) return trimmed;
  }
  return undefined;
}

function resolveTrustedOrigins(baseURL: string): string[] {
  const origins = new Set<string>([baseURL]);
  const envOrigin = process.env.ORIGIN?.trim();
  if (envOrigin) {
    origins.add(envOrigin);
  }
  return Array.from(origins);
}

export function createAuth(db: BetterSQLite3Database<typeof schema>, options?: CreateAuthOptions) {
  const secret = resolveAuthSecret(options?.secret);
  const baseURL =
    firstNonEmpty(options?.baseURL, process.env.BETTER_AUTH_URL, process.env.ORIGIN) ??
    DEFAULT_BASE_URL;
  const trustedOrigins = resolveTrustedOrigins(baseURL);

  return betterAuth({
    secret,
    baseURL,
    trustedOrigins,
    database: drizzleAdapter(db, {
      provider: 'sqlite',
      schema
    }),
    emailAndPassword: {
      enabled: true,
      disableSignUp: !(options?.allowSignUp ?? false)
    },
    session: {
      expiresIn: SESSION_EXPIRES_IN_SECONDS,
      updateAge: SESSION_UPDATE_AGE_SECONDS
    },
    rateLimit: {
      enabled: options?.rateLimitEnabled ?? true,
      storage: 'database',
      window: 60,
      max: 100,
      customRules: {
        '/sign-in/email': {
          window: 60,
          max: 10
        }
      }
    },
    advanced: {
      useSecureCookies: baseURL.startsWith('https://'),
      defaultCookieAttributes: {
        httpOnly: true,
        sameSite: 'lax'
      }
    },
    plugins: options?.plugins ?? []
  });
}

export type AppAuth = ReturnType<typeof createAuth>;
