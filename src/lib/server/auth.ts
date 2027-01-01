// SvelteKit runtime lazy Better Auth singleton.
//
// Ensures pending Drizzle migrations have run before instantiating Better Auth
// outside of SvelteKit build analysis, and wires the SvelteKit cookie plugin.
import { building } from '$app/env';
import { getRequestEvent } from '$app/server';
import { sveltekitCookies } from 'better-auth/svelte-kit';
import { createAuth, type AppAuth } from './auth-config.ts';
import { getDb, runMigrations } from './db/index.ts';

let singleton: AppAuth | undefined;

export function getAuth(): AppAuth {
  if (!singleton) {
    const { db } = getDb();
    if (!building) {
      runMigrations(db);
    }
    singleton = createAuth(db, {
      allowSignUp: false,
      plugins: [sveltekitCookies(getRequestEvent)]
    });
  }

  return singleton;
}

export function resetAuthForTesting(): void {
  singleton = undefined;
}
