import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { schema } from './schema.ts';

/** A live handle to an open SQLite connection and its Drizzle wrapper. */
export interface DbHandle {
  db: BetterSQLite3Database<typeof schema>;
  sqlite: Database.Database;
  close: () => void;
}

/**
 * ADR-2: the four pragmas applied on every connection open, so no caller can forget them.
 * `journal_mode` must be set before the connection starts writing.
 */
const PRAGMAS = [
  'journal_mode = WAL',
  'foreign_keys = ON',
  'busy_timeout = 5000',
  'synchronous = NORMAL'
];

export function createDb(dbPath?: string): DbHandle {
  const resolvedPath = dbPath ?? process.env.DATABASE_PATH ?? './data/app.db';

  // `:memory:` has no parent directory to create; file databases do.
  if (resolvedPath !== ':memory:') {
    fs.mkdirSync(path.dirname(resolvedPath), { recursive: true });
  }

  const sqlite = new Database(resolvedPath);
  for (const pragma of PRAGMAS) {
    sqlite.pragma(pragma);
  }

  const db = drizzle(sqlite, { schema });

  return {
    db,
    sqlite,
    close: () => sqlite.close()
  };
}

let singleton: DbHandle | undefined;

export function getDb(): DbHandle {
  singleton ??= createDb();
  return singleton;
}

export function setDbForTesting(handle: DbHandle): void {
  singleton = handle;
}

export function resetDb(): void {
  if (singleton) {
    singleton.close();
    singleton = undefined;
  }
}

export function resolveMigrationsFolder(customFolder?: string): string {
  const configured = customFolder ?? process.env.MIGRATIONS_DIR;
  if (configured) return configured;

  // Fall back to the repo's `drizzle/` migrations folder. `process.cwd()` is the repo
  // root in local dev; the package-root-relative path (derived from this module's
  // location) is the robust fallback when the working directory differs.
  //
  // Phase 4 note: the Docker image must either `COPY drizzle ./drizzle` (so the
  // cwd-relative path resolves) or set `MIGRATIONS_DIR` to the mounted path.
  const cwdRelative = path.resolve(process.cwd(), 'drizzle');
  return fs.existsSync(cwdRelative)
    ? cwdRelative
    : path.resolve(import.meta.dirname, '../../../../drizzle');
}

export function runMigrations(
  db: BetterSQLite3Database<typeof schema>,
  migrationsFolder?: string
): void {
  const folder = resolveMigrationsFolder(migrationsFolder);

  // No migrations have been generated yet (P3-03); drizzle's `migrate` throws when
  // `meta/_journal.json` is absent. Treat that as a safe no-op. Once migrations exist,
  // this is idempotent thanks to drizzle-kit's migrations bookkeeping table.
  if (!fs.existsSync(path.join(folder, 'meta', '_journal.json'))) {
    return;
  }

  migrate(db, { migrationsFolder: folder });
}
