import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getDb } from '#lib/server/db/index.ts';

export const GET: RequestHandler = () => {
  const timestamp = new Date().toISOString();
  const headers = { 'Cache-Control': 'no-store' };

  try {
    getDb().sqlite.prepare('SELECT 1 AS ok').get();
  } catch {
    // Deliberately opaque: driver errors can expose host paths and internals.
    return json({ status: 'error', db: 'disconnected', timestamp }, { status: 503, headers });
  }

  return json({ status: 'ok', db: 'connected', timestamp }, { headers });
};
