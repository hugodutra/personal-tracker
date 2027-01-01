import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createAuth } from '#lib/server/auth-config.ts';
import {
  createDb,
  resetDb,
  runMigrations,
  setDbForTesting,
  type DbHandle
} from '#lib/server/db/index.ts';
import { seedInitialUser } from '#lib/server/seed-user.ts';

const VALID_TEST_SECRET = 'test-secret-0123456789abcdef0123456789abcdef';
const TEST_AUTH_OPTIONS = {
  secret: VALID_TEST_SECRET,
  baseURL: 'http://localhost:3000'
};

function openMigratedDb(): DbHandle {
  const handle = createDb(':memory:');
  setDbForTesting(handle);
  runMigrations(handle.db);
  return handle;
}

describe('seedInitialUser', () => {
  afterEach(() => {
    resetDb();
  });

  it('creates a user and credential account on the first run with normalized email', async () => {
    const { db, sqlite } = openMigratedDb();

    const result = await seedInitialUser(
      db,
      {
        email: '  Owner@Example.COM  ',
        password: 'correct-horse-battery-staple',
        name: '  Owner User  '
      },
      TEST_AUTH_OPTIONS
    );

    expect(result).toEqual({
      status: 'created',
      email: 'owner@example.com'
    });

    const userRows = sqlite.prepare('SELECT id, email, name FROM user').all() as Array<{
      id: string;
      email: string;
      name: string;
    }>;
    expect(userRows).toHaveLength(1);
    expect(userRows[0]?.email).toBe('owner@example.com');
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
    expect(accountRows[0]?.password).not.toBe('correct-horse-battery-staple');
    expect(fs.existsSync(path.resolve('data', 'app.db'))).toBe(false);
  });

  it('is idempotent on subsequent runs and leaves a single row in user', async () => {
    const { db, sqlite } = openMigratedDb();

    const first = await seedInitialUser(
      db,
      {
        email: 'owner@example.com',
        password: 'correct-horse-battery-staple',
        name: 'Owner User'
      },
      TEST_AUTH_OPTIONS
    );
    expect(first).toEqual({ status: 'created', email: 'owner@example.com' });

    const second = await seedInitialUser(
      db,
      {
        email: '  OWNER@example.com ',
        password: 'different-valid-password-123',
        name: 'Different Name'
      },
      TEST_AUTH_OPTIONS
    );
    expect(second).toEqual({ status: 'exists', email: 'owner@example.com' });

    const userRows = sqlite.prepare('SELECT email, name FROM user').all() as Array<{
      email: string;
      name: string;
    }>;
    expect(userRows).toHaveLength(1);
    expect(userRows[0]).toEqual({ email: 'owner@example.com', name: 'Owner User' });
  });

  it('rejects empty or whitespace-only email', async () => {
    const { db } = openMigratedDb();

    await expect(
      seedInitialUser(
        db,
        { email: '   ', password: 'valid-password-123', name: 'Owner' },
        TEST_AUTH_OPTIONS
      )
    ).rejects.toThrow(/email/i);
  });

  it('rejects empty or whitespace-only name', async () => {
    const { db } = openMigratedDb();

    await expect(
      seedInitialUser(
        db,
        { email: 'owner@example.com', password: 'valid-password-123', name: '   ' },
        TEST_AUTH_OPTIONS
      )
    ).rejects.toThrow(/name/i);
  });

  it('rejects passwords shorter than 8 characters without leaking the password in the error', async () => {
    const { db } = openMigratedDb();
    const shortPassword = 'abc1234';

    let caught: unknown;
    try {
      await seedInitialUser(
        db,
        { email: 'owner@example.com', password: shortPassword, name: 'Owner' },
        TEST_AUTH_OPTIONS
      );
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(Error);
    expect((caught as Error).message).toMatch(/8/);
    expect((caught as Error).message).not.toContain(shortPassword);
  });

  it('allows the seeded user to sign in via a locked-down (allowSignUp: false) createAuth instance', async () => {
    const { db } = openMigratedDb();

    await seedInitialUser(
      db,
      {
        email: 'owner@example.com',
        password: 'correct-horse-battery-staple',
        name: 'Owner User'
      },
      TEST_AUTH_OPTIONS
    );

    const lockedAuth = createAuth(db, {
      ...TEST_AUTH_OPTIONS,
      allowSignUp: false,
      rateLimitEnabled: false
    });

    const signInResult = await lockedAuth.api.signInEmail({
      body: {
        email: 'owner@example.com',
        password: 'correct-horse-battery-staple'
      }
    });

    expect(signInResult.user.email).toBe('owner@example.com');
    expect(signInResult.user.name).toBe('Owner User');
    expect(signInResult.token).toBeTruthy();
  });
});
