// Standalone Node 24 CLI entrypoint for idempotent initial user provisioning.
//
// Run via: pnpm auth:seed [--email <email>] [--name <name>] [--password <password>]
// Uses explicit `.ts` extensions and erasable syntax for Node 24 type stripping.
import { parseArgs } from 'node:util';
import { createDb, runMigrations } from '../src/lib/server/db/index.ts';
import { seedInitialUser } from '../src/lib/server/seed-user.ts';

const USAGE =
  'Usage: pnpm auth:seed [--email <email>] [--name <name>] [--password <password>]\n' +
  'Environment variables: SEED_USER_EMAIL, SEED_USER_NAME, SEED_USER_PASSWORD (flags override env).';

function readCliOptions() {
  const { values } = parseArgs({
    options: {
      email: { type: 'string' },
      name: { type: 'string' },
      password: { type: 'string' }
    },
    allowPositionals: false
  });

  const email = values.email ?? process.env.SEED_USER_EMAIL ?? '';
  const name = values.name ?? process.env.SEED_USER_NAME ?? '';
  const password = values.password ?? process.env.SEED_USER_PASSWORD ?? '';

  const missing: string[] = [];
  if (!email.trim()) missing.push('SEED_USER_EMAIL (--email)');
  if (!name.trim()) missing.push('SEED_USER_NAME (--name)');
  if (!password) missing.push('SEED_USER_PASSWORD (--password)');

  if (missing.length > 0) {
    throw new Error(`Missing required seed input: ${missing.join(', ')}.\n${USAGE}`);
  }

  return { email, name, password };
}

async function main(): Promise<void> {
  const input = readCliOptions();
  const handle = createDb();

  try {
    runMigrations(handle.db);
    const result = await seedInitialUser(handle.db, input);

    if (result.status === 'created') {
      console.log(`auth:seed created user ${result.email}`);
    } else {
      console.log(`auth:seed user already exists (${result.email}); no changes made`);
    }
  } finally {
    handle.close();
  }
}

try {
  await main();
} catch (error) {
  const message = error instanceof Error ? error.message : 'Unknown error during auth:seed.';
  console.error(`auth:seed failed: ${message}`);
  process.exitCode = 1;
}
