import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createDb, resetDb, setDbForTesting } from '#lib/server/db/index.ts';
import { GET } from '../../../../src/routes/api/health/+server.ts';

/** `Date#toISOString()` output: UTC, millisecond precision, trailing `Z`. */
const ISO_8601_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

// The handler never reads the event, so an empty stub stands in for a real RequestEvent.
const event = {} as Parameters<typeof GET>[0];

describe('GET /api/health', () => {
  afterEach(() => {
    resetDb();
  });

  it("returns 200 { status: 'ok', db: 'connected' } with Cache-Control: no-store when the database answers", async () => {
    setDbForTesting(createDb(':memory:'));

    const response = await GET(event);

    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    const { timestamp, ...rest } = (await response.json()) as Record<string, unknown>;
    expect(rest).toEqual({ status: 'ok', db: 'connected' });
    expect(timestamp).toMatch(ISO_8601_UTC);
    expect(fs.existsSync(path.resolve('data', 'app.db'))).toBe(false);
  });

  it("returns 503 { status: 'error', db: 'disconnected' } with Cache-Control: no-store when the database is closed", async () => {
    const closed = createDb(':memory:');
    closed.close();
    setDbForTesting(closed);

    const response = await GET(event);

    expect(response.status).toBe(503);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    const { timestamp, ...rest } = (await response.json()) as Record<string, unknown>;
    // Exact key set: proves no error message, stack trace, or host path rides along.
    expect(rest).toEqual({ status: 'error', db: 'disconnected' });
    expect(timestamp).toMatch(ISO_8601_UTC);
    expect(fs.existsSync(path.resolve('data', 'app.db'))).toBe(false);
  });
});
