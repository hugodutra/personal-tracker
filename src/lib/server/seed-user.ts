// Pure Node/TypeScript idempotent initial user seeder.
//
// Deliberately imports no `$app/*` SvelteKit virtual modules and uses only
// erasable TypeScript syntax so Node 24 runs it directly via type stripping.
import { eq } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { createAuth, type CreateAuthOptions } from './auth-config.ts';
import { schema, user } from './db/schema.ts';

const MIN_PASSWORD_LENGTH = 8;

export interface SeedUserInput {
  email: string;
  password: string;
  name: string;
}

export type SeedUserResult =
  { status: 'created'; email: string } | { status: 'exists'; email: string };

export async function seedInitialUser(
  db: BetterSQLite3Database<typeof schema>,
  input: SeedUserInput,
  authOptions?: CreateAuthOptions
): Promise<SeedUserResult> {
  const email = input.email.trim().toLowerCase();
  const name = input.name.trim();
  const { password } = input;

  if (!email) {
    throw new Error('User email is required and cannot be empty.');
  }

  if (!name) {
    throw new Error('User name is required and cannot be empty.');
  }

  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`User password must be at least ${MIN_PASSWORD_LENGTH} characters long.`);
  }

  const existing = db.select({ id: user.id }).from(user).where(eq(user.email, email)).get();
  if (existing) {
    return { status: 'exists', email };
  }

  const auth = createAuth(db, {
    allowSignUp: true,
    rateLimitEnabled: false,
    ...authOptions
  });

  await auth.api.signUpEmail({
    body: {
      email,
      password,
      name
    }
  });

  return { status: 'created', email };
}
