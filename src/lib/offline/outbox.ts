import type { OutboxMutation, SyncMetaRecord, SyncOperation } from '../sync/types.ts';
import type { SixMonthsDb } from './db.ts';

export const SYNC_META_KEY = 'sync_state' as const;

export interface EnqueueOutboxMutationInput {
  entity: string;
  recordId: string;
  operation: SyncOperation;
  payload: Record<string, unknown>;
  updatedAt?: number;
  deletedAt?: number | null;
}

export interface SaveSyncMetaInput {
  lastPulledAt: number;
  lastSyncedAt: number | null;
}

/**
 * Enqueues a mutation into the local IndexedDB outbox.
 * Uses `crypto.randomUUID()` (requires a Secure Context in browsers: HTTPS or localhost).
 */
export async function enqueueOutboxMutation(
  db: SixMonthsDb,
  input: EnqueueOutboxMutationInput
): Promise<OutboxMutation> {
  const createdAt = Date.now();
  const mutation: OutboxMutation = {
    id: crypto.randomUUID(),
    entity: input.entity,
    recordId: input.recordId,
    operation: input.operation,
    payload: input.payload,
    updatedAt: input.updatedAt ?? createdAt,
    deletedAt: input.deletedAt ?? null,
    createdAt,
    attempts: 0
  };

  await db.outbox.add(mutation);
  return mutation;
}

/** Returns all pending outbox mutations in FIFO (`createdAt` ascending) order. */
export async function listPendingOutbox(db: SixMonthsDb): Promise<OutboxMutation[]> {
  return db.outbox.orderBy('createdAt').toArray();
}

/** Returns the number of pending mutations currently queued in the outbox. */
export async function countPendingOutbox(db: SixMonthsDb): Promise<number> {
  return db.outbox.count();
}

/**
 * Increments `attempts` for failed mutations inside a single transaction.
 * Never drops mutations automatically on transient sync failures.
 */
export async function incrementOutboxAttempts(
  db: SixMonthsDb,
  ids: readonly string[]
): Promise<void> {
  if (ids.length === 0) {
    return;
  }

  await db.transaction('rw', db.outbox, async () => {
    await db.outbox
      .where('id')
      .anyOf([...ids])
      .modify((mutation) => {
        mutation.attempts += 1;
      });
  });
}

/**
 * Deletes only server-acknowledged mutation IDs in a single transaction,
 * preserving any concurrent newly queued writes.
 */
export async function acknowledgeOutboxIds(
  db: SixMonthsDb,
  acceptedIds: readonly string[]
): Promise<void> {
  if (acceptedIds.length === 0) {
    return;
  }

  await db.transaction('rw', db.outbox, async () => {
    await db.outbox.bulkDelete([...acceptedIds]);
  });
}

/** Reads the persisted sync metadata, defaulting to an unsynced initial state. */
export async function getSyncMeta(db: SixMonthsDb): Promise<SyncMetaRecord> {
  const existing = await db.syncMeta.get(SYNC_META_KEY);
  return existing ?? { key: SYNC_META_KEY, lastPulledAt: 0, lastSyncedAt: null };
}

/** Persists the sync watermark and last-synced timestamp. */
export async function saveSyncMeta(
  db: SixMonthsDb,
  input: SaveSyncMetaInput
): Promise<SyncMetaRecord> {
  const record: SyncMetaRecord = {
    key: SYNC_META_KEY,
    lastPulledAt: input.lastPulledAt,
    lastSyncedAt: input.lastSyncedAt
  };
  await db.syncMeta.put(record);
  return record;
}
