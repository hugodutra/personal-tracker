import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createDb,
  getDb,
  resetDb,
  resolveMigrationsFolder,
  runMigrations,
  setDbForTesting
} from '#lib/server/db/index.ts';

describe('createDb pragmas', () => {
  it('enforces the ADR-2 pragmas on an in-memory database', () => {
    const { sqlite } = createDb(':memory:');
    expect(sqlite.pragma('journal_mode', { simple: true })).toBe('memory');
    expect(sqlite.pragma('foreign_keys', { simple: true })).toBe(1);
    expect(sqlite.pragma('busy_timeout', { simple: true })).toBe(5000);
    expect(sqlite.pragma('synchronous', { simple: true })).toBe(1);
    sqlite.close();
  });

  it('enforces WAL and the ADR-2 pragmas on a file database', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'personal-tracker-'));
    const file = path.join(dir, 'test.db');
    const { sqlite } = createDb(file);
    expect(sqlite.pragma('journal_mode', { simple: true })).toBe('wal');
    expect(sqlite.pragma('foreign_keys', { simple: true })).toBe(1);
    expect(sqlite.pragma('busy_timeout', { simple: true })).toBe(5000);
    expect(sqlite.pragma('synchronous', { simple: true })).toBe(1);
    sqlite.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

describe('resolveMigrationsFolder', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('prefers the explicit custom folder', () => {
    expect(resolveMigrationsFolder('/custom/migrations')).toBe('/custom/migrations');
  });

  it('honors the MIGRATIONS_DIR override', () => {
    vi.stubEnv('MIGRATIONS_DIR', '/env/migrations');
    expect(resolveMigrationsFolder()).toBe('/env/migrations');
  });

  it('falls back to a drizzle folder when unset', () => {
    const resolved = resolveMigrationsFolder();
    expect(path.isAbsolute(resolved)).toBe(true);
    expect(resolved.endsWith('drizzle')).toBe(true);
  });
});

describe('runMigrations', () => {
  it('is a safe no-op when meta/_journal.json is absent', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'migrations-'));
    const { db, sqlite } = createDb(':memory:');
    expect(() => runMigrations(db, dir)).not.toThrow();
    sqlite.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

describe('singleton & dependency injection', () => {
  afterEach(() => {
    resetDb();
  });

  it('injects and resets a test handle without touching ./data/app.db', () => {
    const handle = createDb(':memory:');
    const closeSpy = vi.spyOn(handle, 'close');
    setDbForTesting(handle);
    expect(getDb()).toBe(handle);
    resetDb();
    expect(closeSpy).toHaveBeenCalledTimes(1);

    const second = createDb(':memory:');
    setDbForTesting(second);
    expect(getDb()).toBe(second);
    resetDb();

    expect(fs.existsSync(path.resolve('data', 'app.db'))).toBe(false);
  });
});
