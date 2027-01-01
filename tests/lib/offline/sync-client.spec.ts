import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createOfflineDb, type SixMonthsDb } from '#lib/offline/db.ts';
import {
  countPendingOutbox,
  enqueueOutboxMutation,
  getSyncMeta,
  listPendingOutbox,
  saveSyncMeta
} from '#lib/offline/outbox.ts';
import { attachSyncTriggers, runSync } from '#lib/offline/sync-client.ts';

describe('runSync (offline + auth interaction contract)', () => {
  let db: SixMonthsDb;

  beforeEach(() => {
    db = createOfflineDb(`six-months-sync-test-${crypto.randomUUID()}`);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await db.delete();
  });

  it('returns offline without calling fetch or touching outbox when isOnline() is false', async () => {
    const mutation = await enqueueOutboxMutation(db, {
      entity: 'body_metric',
      recordId: 'metric-1',
      operation: 'upsert',
      payload: { weightKg: 82.1 }
    });
    const fetchFn = vi.fn<typeof fetch>();

    const result = await runSync(db, {
      fetchFn,
      isOnline: () => false
    });

    expect(result).toEqual({ status: 'offline', pendingCount: 1 });
    expect(fetchFn).not.toHaveBeenCalled();

    const pending = await listPendingOutbox(db);
    expect(pending).toHaveLength(1);
    expect(pending[0]?.id).toBe(mutation.id);
    expect(pending[0]?.attempts).toBe(0);
  });

  it('returns offline, preserves outbox, and increments attempts when fetch rejects with a network error', async () => {
    const mutation = await enqueueOutboxMutation(db, {
      entity: 'workout_session',
      recordId: 'session-1',
      operation: 'upsert',
      payload: { title: 'Upper A' }
    });
    const fetchFn = vi.fn<typeof fetch>().mockRejectedValue(new TypeError('Failed to fetch'));

    const result = await runSync(db, {
      fetchFn,
      isOnline: () => true
    });

    expect(result).toEqual({ status: 'offline', pendingCount: 1 });
    expect(fetchFn).toHaveBeenCalledOnce();

    const pending = await listPendingOutbox(db);
    expect(pending).toHaveLength(1);
    expect(pending[0]?.id).toBe(mutation.id);
    expect(pending[0]?.attempts).toBe(1);
  });

  it('returns unauthorized and leaves outbox and attempt counts untouched on HTTP 401', async () => {
    const mutation = await enqueueOutboxMutation(db, {
      entity: 'body_metric',
      recordId: 'metric-1',
      operation: 'upsert',
      payload: { weightKg: 81.9 }
    });
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' }
      })
    );

    const result = await runSync(db, {
      fetchFn,
      isOnline: () => true
    });

    expect(result).toEqual({ status: 'unauthorized', pendingCount: 1 });

    const pending = await listPendingOutbox(db);
    expect(pending).toHaveLength(1);
    expect(pending[0]?.id).toBe(mutation.id);
    expect(pending[0]?.attempts).toBe(0);
    expect(await getSyncMeta(db)).toEqual({
      key: 'sync_state',
      lastPulledAt: 0,
      lastSyncedAt: null
    });
  });

  it('acknowledges only acceptedIds, retains unaccepted mutations, and updates syncMeta on HTTP 200', async () => {
    await saveSyncMeta(db, {
      lastPulledAt: 1_700_000_000_000,
      lastSyncedAt: 1_700_000_000_000
    });

    const first = await enqueueOutboxMutation(db, {
      entity: 'body_metric',
      recordId: 'metric-1',
      operation: 'upsert',
      payload: { weightKg: 81.8 },
      updatedAt: 1_700_000_001_000
    });
    const second = await enqueueOutboxMutation(db, {
      entity: 'workout_session',
      recordId: 'session-1',
      operation: 'upsert',
      payload: { title: 'Lower A' },
      updatedAt: 1_700_000_002_000
    });

    const serverTime = 1_700_000_010_000;
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          acceptedIds: [first.id, 'non-existent-id'],
          serverChanges: [],
          serverTime
        }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        }
      )
    );

    const result = await runSync(db, {
      fetchFn,
      isOnline: () => true
    });

    expect(result).toEqual({
      status: 'synced',
      acceptedCount: 1,
      pendingCount: 1,
      serverTime
    });

    // Verify wire request strips local-only metadata and sends lastPulledAt.
    expect(fetchFn).toHaveBeenCalledWith(
      '/api/sync',
      expect.objectContaining({
        method: 'POST',
        headers: { 'Content-Type': 'application/json' }
      })
    );
    const requestInit = fetchFn.mock.calls[0]?.[1];
    expect(typeof requestInit?.body).toBe('string');
    const sentBody = JSON.parse(requestInit?.body as string) as {
      lastPulledAt: number;
      clientMutations: Record<string, unknown>[];
    };
    expect(sentBody.lastPulledAt).toBe(1_700_000_000_000);
    expect(sentBody.clientMutations).toHaveLength(2);
    expect('createdAt' in sentBody.clientMutations[0]).toBe(false);
    expect('attempts' in sentBody.clientMutations[0]).toBe(false);

    // Only acceptedIds removed; unaccepted mutations stay intact.
    const remaining = await listPendingOutbox(db);
    expect(remaining.map((item) => item.id)).toEqual([second.id]);
    expect(await countPendingOutbox(db)).toBe(1);

    expect(await getSyncMeta(db)).toEqual({
      key: 'sync_state',
      lastPulledAt: serverTime,
      lastSyncedAt: serverTime
    });
  });

  it('returns error, preserves outbox, and increments attempts on HTTP 500', async () => {
    const mutation = await enqueueOutboxMutation(db, {
      entity: 'body_metric',
      recordId: 'metric-1',
      operation: 'upsert',
      payload: { weightKg: 82.0 }
    });
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ error: 'Internal Server Error' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' }
      })
    );

    const result = await runSync(db, {
      fetchFn,
      isOnline: () => true
    });

    expect(result).toEqual({
      status: 'error',
      httpStatus: 500,
      pendingCount: 1
    });

    const pending = await listPendingOutbox(db);
    expect(pending).toHaveLength(1);
    expect(pending[0]?.id).toBe(mutation.id);
    expect(pending[0]?.attempts).toBe(1);
    expect(await getSyncMeta(db)).toEqual({
      key: 'sync_state',
      lastPulledAt: 0,
      lastSyncedAt: null
    });
  });

  it('treats malformed HTTP 200 responses as error without wiping outbox or updating syncMeta', async () => {
    const mutation = await enqueueOutboxMutation(db, {
      entity: 'body_metric',
      recordId: 'metric-1',
      operation: 'upsert',
      payload: { weightKg: 82.0 }
    });
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(
      new Response('<html>captive portal</html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html' }
      })
    );

    const result = await runSync(db, {
      fetchFn,
      isOnline: () => true
    });

    expect(result).toEqual({
      status: 'error',
      httpStatus: 200,
      pendingCount: 1
    });

    const pending = await listPendingOutbox(db);
    expect(pending).toHaveLength(1);
    expect(pending[0]?.id).toBe(mutation.id);
    expect(pending[0]?.attempts).toBe(1);
  });
});

describe('attachSyncTriggers', () => {
  it('triggers callback on window online and document visibilitychange (visible only) and cleans up', () => {
    const windowTarget = new EventTarget();
    const documentTarget = new EventTarget() as EventTarget & { visibilityState: string };
    documentTarget.visibilityState = 'visible';

    const callback = vi.fn();
    const cleanup = attachSyncTriggers(callback, {
      win: windowTarget as unknown as Window,
      doc: documentTarget as unknown as Document
    });

    windowTarget.dispatchEvent(new Event('online'));
    expect(callback).toHaveBeenCalledTimes(1);

    documentTarget.visibilityState = 'hidden';
    documentTarget.dispatchEvent(new Event('visibilitychange'));
    expect(callback).toHaveBeenCalledTimes(1);

    documentTarget.visibilityState = 'visible';
    documentTarget.dispatchEvent(new Event('visibilitychange'));
    expect(callback).toHaveBeenCalledTimes(2);

    cleanup();

    windowTarget.dispatchEvent(new Event('online'));
    documentTarget.dispatchEvent(new Event('visibilitychange'));
    expect(callback).toHaveBeenCalledTimes(2);
  });
});
