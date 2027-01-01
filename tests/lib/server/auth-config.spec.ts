import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createAuth,
  resolveAuthSecret,
  SESSION_EXPIRES_IN_SECONDS,
  SESSION_UPDATE_AGE_SECONDS
} from '#lib/server/auth-config.ts';
import {
  createDb,
  resetDb,
  runMigrations,
  setDbForTesting,
  type DbHandle
} from '#lib/server/db/index.ts';

const VALID_TEST_SECRET = 'test-secret-0123456789abcdef0123456789abcdef';

/** Opens an isolated in-memory database, exposing the raw handle for schema assertions. */
function openMigratedDb(): DbHandle {
  const handle = createDb(':memory:');
  setDbForTesting(handle);
  runMigrations(handle.db);
  return handle;
}

/** `SELECT name FROM sqlite_master` filtered to non-internal objects of the given type, sorted. */
function sqliteObjects(sqlite: DbHandle['sqlite'], type: 'table' | 'index'): string[] {
  return (
    sqlite
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = ? AND name NOT LIKE 'sqlite_%' AND name != '__drizzle_migrations' ORDER BY name"
      )
      .all(type) as Array<{ name: string }>
  ).map((row) => row.name);
}

/** Column names for a table, in declaration order. */
function columns(sqlite: DbHandle['sqlite'], table: string): string[] {
  return (sqlite.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).map(
    (column) => column.name
  );
}

function jsonPost(url: string, body: Record<string, unknown>, origin?: string): Request {
  const resolvedOrigin = origin ?? new URL(url).origin;
  return new Request(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: resolvedOrigin
    },
    body: JSON.stringify(body)
  });
}

describe('runMigrations (auth schema)', () => {
  afterEach(() => {
    resetDb();
  });

  it('applies cleanly and creates the user, session, account, verification, and rate_limit tables', () => {
    const { sqlite } = openMigratedDb();

    const tables = sqliteObjects(sqlite, 'table');
    expect(tables).toEqual(['account', 'rate_limit', 'session', 'user', 'verification']);
    expect(fs.existsSync(path.resolve('data', 'app.db'))).toBe(false);
  });

  it('is idempotent: running the migrations again neither throws nor duplicates tables', () => {
    const { db, sqlite } = openMigratedDb();
    const before = sqliteObjects(sqlite, 'table');

    expect(() => runMigrations(db)).not.toThrow();

    expect(sqliteObjects(sqlite, 'table')).toEqual(before);
  });

  it('creates the session_userId_idx, account_userId_idx, and verification_identifier_idx indexes', () => {
    const { sqlite } = openMigratedDb();

    expect(sqliteObjects(sqlite, 'index')).toEqual(
      expect.arrayContaining([
        'account_userId_idx',
        'session_userId_idx',
        'verification_identifier_idx'
      ])
    );
  });

  it('gives rate_limit an id, a unique key, count, and last_request', () => {
    const { sqlite } = openMigratedDb();

    expect(columns(sqlite, 'rate_limit')).toEqual(['id', 'key', 'count', 'last_request']);

    const uniqueIndexes = (
      sqlite.prepare('PRAGMA index_list(rate_limit)').all() as Array<{
        name: string;
        unique: number;
      }>
    )
      .filter((index) => index.unique === 1)
      .map((index) => index.name);
    expect(uniqueIndexes).toContain('rate_limit_key_unique');

    const uniqueKeyColumns = (
      sqlite.prepare("PRAGMA index_info('rate_limit_key_unique')").all() as Array<{ name: string }>
    ).map((column) => column.name);
    expect(uniqueKeyColumns).toEqual(['key']);
  });
});

describe('resolveAuthSecret', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('rejects missing, empty, or whitespace-only secrets', () => {
    vi.stubEnv('BETTER_AUTH_SECRET', '');
    expect(() => resolveAuthSecret()).toThrow(/required/i);
    expect(() => resolveAuthSecret('')).toThrow(/required/i);
    expect(() => resolveAuthSecret('   ')).toThrow(/required/i);
  });

  it('rejects secrets shorter than 32 characters', () => {
    expect(() => resolveAuthSecret('a'.repeat(31))).toThrow(/32/);
  });

  it('rejects replace-with-* placeholder secrets', () => {
    expect(() => resolveAuthSecret('replace-with-a-real-32-character-secret-value')).toThrow(
      /placeholder/i
    );
    expect(() => resolveAuthSecret('REPLACE-WITH-PRODUCTION-SECRET-VALUE-12345')).toThrow(
      /placeholder/i
    );
  });

  it('rejects Better Auth default fallback secrets', () => {
    expect(() => resolveAuthSecret('better-auth-secret-123456789')).toThrow();
    expect(() => resolveAuthSecret('better-auth-secret-12345678901234567890')).toThrow(
      /default fallback/i
    );
  });

  it('accepts a valid 32+ character secret directly or from BETTER_AUTH_SECRET', () => {
    const exact32 = '0123456789abcdef0123456789abcdef';
    expect(resolveAuthSecret(exact32)).toBe(exact32);

    vi.stubEnv('BETTER_AUTH_SECRET', VALID_TEST_SECRET);
    expect(resolveAuthSecret()).toBe(VALID_TEST_SECRET);
  });
});

describe('createAuth', () => {
  afterEach(() => {
    resetDb();
    vi.unstubAllEnvs();
  });

  it('rejects POST /api/auth/sign-up/email with 400 EMAIL_PASSWORD_SIGN_UP_DISABLED when allowSignUp is false', async () => {
    const { db } = openMigratedDb();
    const auth = createAuth(db, {
      secret: VALID_TEST_SECRET,
      baseURL: 'http://localhost:3000',
      allowSignUp: false,
      rateLimitEnabled: false
    });

    const response = await auth.handler(
      jsonPost('http://localhost:3000/api/auth/sign-up/email', {
        name: 'Test User',
        email: 'blocked@example.com',
        password: 'super-secure-password-123'
      })
    );

    expect(response.status).toBe(400);
    const body = (await response.json()) as { code?: string; message?: string };
    expect(body.code).toBe('EMAIL_PASSWORD_SIGN_UP_DISABLED');
  });

  it('creates a user and credential account when allowSignUp is true, and signs in with allowSignUp false', async () => {
    const { db, sqlite } = openMigratedDb();
    const bootstrapAuth = createAuth(db, {
      secret: VALID_TEST_SECRET,
      baseURL: 'http://localhost:3000',
      allowSignUp: true,
      rateLimitEnabled: false
    });

    const signUpResponse = await bootstrapAuth.handler(
      jsonPost('http://localhost:3000/api/auth/sign-up/email', {
        name: 'Owner User',
        email: 'owner@example.com',
        password: 'correct-horse-battery-staple'
      })
    );
    expect(signUpResponse.status).toBe(200);

    const userRows = sqlite
      .prepare('SELECT id, email, name FROM user WHERE email = ?')
      .all('owner@example.com') as Array<{ id: string; email: string; name: string }>;
    expect(userRows).toHaveLength(1);
    expect(userRows[0]?.name).toBe('Owner User');

    const accountRows = sqlite
      .prepare('SELECT provider_id, user_id, password FROM account WHERE user_id = ?')
      .all(userRows[0].id) as Array<{
      provider_id: string;
      user_id: string;
      password: string | null;
    }>;
    expect(accountRows).toHaveLength(1);
    expect(accountRows[0]?.provider_id).toBe('credential');
    expect(accountRows[0]?.password).toBeTruthy();

    const lockedAuth = createAuth(db, {
      secret: VALID_TEST_SECRET,
      baseURL: 'http://localhost:3000',
      allowSignUp: false,
      rateLimitEnabled: false
    });

    const signInResponse = await lockedAuth.handler(
      jsonPost('http://localhost:3000/api/auth/sign-in/email', {
        email: 'owner@example.com',
        password: 'correct-horse-battery-staple'
      })
    );
    expect(signInResponse.status).toBe(200);

    const signInBody = (await signInResponse.json()) as {
      user?: { email?: string };
      token?: string;
    };
    expect(signInBody.user?.email).toBe('owner@example.com');
    expect(signInBody.token).toBeTruthy();
    expect(signInResponse.headers.get('set-cookie')).toContain('better-auth.session_token=');
  });

  it('configures a 60-day sliding session (5,184,000s) refreshed every 24 hours (86,400s)', async () => {
    const { db, sqlite } = openMigratedDb();
    const auth = createAuth(db, {
      secret: VALID_TEST_SECRET,
      baseURL: 'http://localhost:3000',
      allowSignUp: true,
      rateLimitEnabled: false
    });

    expect(SESSION_EXPIRES_IN_SECONDS).toBe(5_184_000);
    expect(SESSION_UPDATE_AGE_SECONDS).toBe(86_400);
    expect(auth.options.session?.expiresIn).toBe(5_184_000);
    expect(auth.options.session?.updateAge).toBe(86_400);

    const signUpResponse = await auth.handler(
      jsonPost('http://localhost:3000/api/auth/sign-up/email', {
        name: 'Session Check',
        email: 'session@example.com',
        password: 'correct-horse-battery-staple'
      })
    );
    expect(signUpResponse.status).toBe(200);

    const sessionRow = sqlite
      .prepare('SELECT created_at, expires_at FROM session LIMIT 1')
      .get() as { created_at: number; expires_at: number } | undefined;
    expect(sessionRow).toBeDefined();

    const lifetimeSeconds = Math.round((sessionRow!.expires_at - sessionRow!.created_at) / 1000);
    expect(lifetimeSeconds).toBeGreaterThanOrEqual(5_184_000 - 5);
    expect(lifetimeSeconds).toBeLessThanOrEqual(5_184_000 + 5);
  });

  it('sets useSecureCookies based on https:// vs http:// and enforces httpOnly + sameSite lax', async () => {
    const { db } = openMigratedDb();
    vi.stubEnv('ORIGIN', 'https://fit.example.com');

    const httpsAuth = createAuth(db, {
      secret: VALID_TEST_SECRET,
      baseURL: 'https://fit.example.com',
      allowSignUp: true,
      rateLimitEnabled: false
    });

    expect(httpsAuth.options.advanced?.useSecureCookies).toBe(true);
    expect(httpsAuth.options.advanced?.defaultCookieAttributes).toEqual({
      httpOnly: true,
      sameSite: 'lax'
    });
    expect(httpsAuth.options.trustedOrigins).toEqual(['https://fit.example.com']);

    const httpsSignUp = await httpsAuth.handler(
      jsonPost('https://fit.example.com/api/auth/sign-up/email', {
        name: 'Secure Cookie User',
        email: 'cookies@example.com',
        password: 'correct-horse-battery-staple'
      })
    );
    expect(httpsSignUp.status).toBe(200);
    const httpsCookie = httpsSignUp.headers.get('set-cookie') ?? '';
    expect(httpsCookie).toContain('HttpOnly');
    expect(httpsCookie).toContain('SameSite=Lax');
    expect(httpsCookie).toContain('Secure');

    vi.stubEnv('ORIGIN', 'http://localhost:3000');
    const httpAuth = createAuth(db, {
      secret: VALID_TEST_SECRET,
      baseURL: 'http://localhost:3000',
      allowSignUp: false,
      rateLimitEnabled: false
    });

    expect(httpAuth.options.advanced?.useSecureCookies).toBe(false);
    expect(httpAuth.options.advanced?.defaultCookieAttributes).toEqual({
      httpOnly: true,
      sameSite: 'lax'
    });

    const httpSignIn = await httpAuth.handler(
      jsonPost('http://localhost:3000/api/auth/sign-in/email', {
        email: 'cookies@example.com',
        password: 'correct-horse-battery-staple'
      })
    );
    expect(httpSignIn.status).toBe(200);
    const httpCookie = httpSignIn.headers.get('set-cookie') ?? '';
    expect(httpCookie).toContain('HttpOnly');
    expect(httpCookie).toContain('SameSite=Lax');
    expect(httpCookie).not.toMatch(/;\s*Secure\b/i);
  });

  it('persists rate limits in SQLite rate_limit table and returns 429 after exceeding /sign-in/email limit', async () => {
    const { db, sqlite } = openMigratedDb();
    const auth = createAuth(db, {
      secret: VALID_TEST_SECRET,
      baseURL: 'http://localhost:3000',
      allowSignUp: false,
      rateLimitEnabled: true
    });

    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) {
      const response = await auth.handler(
        jsonPost('http://localhost:3000/api/auth/sign-in/email', {
          email: 'nonexistent@example.com',
          password: 'wrong-password-12345'
        })
      );
      statuses.push(response.status);
    }

    // First 10 requests pass rate limiting (and fail credentials with 401), 11th is throttled with 429.
    expect(statuses.slice(0, 10)).toEqual(Array.from({ length: 10 }, () => 401));
    expect(statuses[10]).toBe(429);

    const rateLimitRows = sqlite
      .prepare('SELECT key, count, last_request FROM rate_limit')
      .all() as Array<{ key: string; count: number; last_request: number }>;
    expect(rateLimitRows).toHaveLength(1);
    expect(rateLimitRows[0]?.key).toContain('/sign-in/email');
    expect(rateLimitRows[0]?.count).toBe(10);
    expect(rateLimitRows[0]?.last_request).toBeGreaterThan(0);
  });
});
