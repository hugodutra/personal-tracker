import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { parseSyncRequest, processSyncRequest, SyncValidationError } from '#lib/server/sync/lww.ts';
import type { SyncRequest } from '#lib/sync/types.ts';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

export const POST: RequestHandler = async ({ request, locals }) => {
  // Defense-in-depth auth check (hooks.server.ts also enforces session auth on /api/*).
  if (!locals.user) {
    return json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE_HEADERS });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid JSON body' }, { status: 400, headers: NO_STORE_HEADERS });
  }

  let parsed: SyncRequest;
  try {
    parsed = parseSyncRequest(body);
  } catch (err) {
    const message = err instanceof SyncValidationError ? err.message : 'Invalid sync request';
    return json({ error: message }, { status: 400, headers: NO_STORE_HEADERS });
  }

  // Phase 3 registers no domain entity handlers; mutations remain unacknowledged until Phase 5 tables land.
  const result = await processSyncRequest(parsed, {});
  return json(result, { status: 200, headers: NO_STORE_HEADERS });
};
