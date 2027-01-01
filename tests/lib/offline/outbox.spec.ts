import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createOfflineDb, type SixMonthsDb } from '#lib/offline/db.ts';
import {
  acknowledgeOutboxIds,
  countPendingOutbox,
  enqueueOutboxMutation,
  getSyncMeta,
  incrementOutboxAttempts,
  listPendingOutbox,
  saveSyncMeta
} from '#lib/offline/outbox.ts';
import { toSyncMutationInput } from '#lib/sync/types.ts';

const UUID_V4_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

describe('offline outbox queue', () => {
  let db: SixMonthsDb;

  beforeEach(() => {
    db = createOfflineDb(`six-months-test-${crypto.randomUUID()}`);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await db.delete();
  });

  it('enqueues mutations with UUIDv4 ids, timestamps, and zero attempts in FIFO order', async () => {
    const nowSpy = vi.spyOn(Date, 'now');
    nowSpy.mockReturnValueOnce(1_700_000_000_100);
    nowSpy.mockReturnValueOnce(1_700_000_000_200);
    nowSpy.mockReturnValueOnce(1_700_000_000_300);

    const first = await enqueueOutboxMutation(db, {
      entity: 'body_metric',
      recordId: 'metric-1',
      operation: 'upsert',
      payload: { weightKg: 82.5 }
    });
    const second = await enqueueOutboxMutation(db, {
      entity: 'workout_session',
      recordId: 'session-1',
      operation: 'upsert',
      payload: { title: 'Upper A' },
      updatedAt: 1_700_000_000_150
    });
    const third = await enqueueOutboxMutation(db, {
      entity: 'body_metric',
      recordId: 'metric-1',
      operation: 'delete',
      payload: {},
      deletedAt: 1_700_000_000_300
    });

    expect(first.id).toMatch(UUID_V4_PATTERN);
    expect(first.createdAt).toBe(1_700_000_000_100);
    expect(first.updatedAt).toBe(1_700_000_000_100);
    expect(first.deletedAt).toBeNull();
    expect(first.attempts).toBe(0);

    expect(second.updatedAt).toBe(1_700_000_000_150);
    expect(third.deletedAt).toBe(1_700_000_000_300);

    expect(await countPendingOutbox(db)).toBe(3);

    const pending = await listPendingOutbox(db);
    expect(pending.map((item) => item.id)).toEqual([first.id, second.id, third.id]);
  });

  it('strips local-only createdAt and attempts fields in toSyncMutationInput', async () => {
    const mutation = await enqueueOutboxMutation(db, {
      entity: 'workout_set',
      recordId: 'set-42',
      operation: 'upsert',
      payload: { reps: 8, weightKg: 100 },
      updatedAt: 1_700_000_001_000,
      deletedAt: null
    });

    const wire = toSyncMutationInput(mutation);

    expect(wire).toEqual({
      id: mutation.id,
      entity: 'workout_set',
      recordId: 'set-42',
      operation: 'upsert',
      payload: { reps: 8, weightKg: 100 },
      updatedAt: 1_700_000_001_000,
      deletedAt: null
    });
    expect('createdAt' in wire).toBe(false);
    expect('attempts' in wire).toBe(false);
  });

  it('increments attempts for failed mutations without deleting any entries', async () => {
    const first = await enqueueOutboxMutation(db, {
      entity: 'body_metric',
      recordId: 'metric-1',
      operation: 'upsert',
      payload: { weightKg: 81.2 }
    });
    const second = await enqueueOutboxMutation(db, {
      entity: 'body_metric',
      recordId: 'metric-2',
      operation: 'upsert',
      payload: { weightKg: 81.0 }
    });

    await incrementOutboxAttempts(db, [first.id]);
    await incrementOutboxAttempts(db, [first.id, second.id]);
    await incrementOutboxAttempts(db, []);

    const pending = await listPendingOutbox(db);
    const byId = new Map(pending.map((item) => [item.id, item]));

    expect(await countPendingOutbox(db)).toBe(2);
    expect(byId.get(first.id)?.attempts).toBe(2);
    expect(byId.get(second.id)?.attempts).toBe(1);
  });

  it('acknowledges only accepted IDs and keeps unacknowledged entries intact', async () => {
    const first = await enqueueOutboxMutation(db, {
      entity: 'workout_session',
      recordId: 'session-1',
      operation: 'upsert',
      payload: { title: 'Lower A' }
    });
    const second = await enqueueOutboxMutation(db, {
      entity: 'workout_session',
      recordId: 'session-2',
      operation: 'upsert',
      payload: { title: 'Upper B' }
    });
    const third = await enqueueOutboxMutation(db, {
      entity: 'workout_session',
      recordId: 'session-3',
      operation: 'delete',
      payload: {},
      deletedAt: Date.now()
    });

    await acknowledgeOutboxIds(db, [first.id, third.id]);

    expect(await countPendingOutbox(db)).toBe(1);
    const remaining = await listPendingOutbox(db);
    expect(remaining.map((item) => item.id)).toEqual([second.id]);

    await acknowledgeOutboxIds(db, []);
    expect(await countPendingOutbox(db)).toBe(1);
  });

  it('returns default sync metadata and persists updates via saveSyncMeta', async () => {
    const initial = await getSyncMeta(db);
    expect(initial).toEqual({
      key: 'sync_state',
      lastPulledAt: 0,
      lastSyncedAt: null
    });

    const saved = await saveSyncMeta(db, {
      lastPulledAt: 1_700_000_010_000,
      lastSyncedAt: 1_700_000_010_500
    });
    expect(saved).toEqual({
      key: 'sync_state',
      lastPulledAt: 1_700_000_010_000,
      lastSyncedAt: 1_700_000_010_500
    });

    expect(await getSyncMeta(db)).toEqual(saved);

    const updated = await saveSyncMeta(db, {
      lastPulledAt: 1_700_000_020_000,
      lastSyncedAt: 1_700_000_020_250
    });
    expect(await getSyncMeta(db)).toEqual(updated);
  });
});
