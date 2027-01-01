export type SyncOperation = 'upsert' | 'delete';

export interface SyncRecordBase {
  id: string;
  /** UTC epoch milliseconds. */
  updatedAt: number;
  /** UTC epoch milliseconds when soft-deleted, or null if active. */
  deletedAt: number | null;
}

/**
 * Wire shape sent to `POST /api/sync`.
 * Intentionally omits local-only `createdAt` and `attempts` fields.
 */
export interface SyncMutationInput {
  id: string;
  entity: string;
  recordId: string;
  operation: SyncOperation;
  payload: Record<string, unknown>;
  updatedAt: number;
  deletedAt: number | null;
}

/** Local IndexedDB outbox record. */
export type OutboxMutation = SyncMutationInput & {
  createdAt: number;
  attempts: number;
};

/** Strips local-only outbox metadata (`createdAt`, `attempts`) before network serialization. */
export function toSyncMutationInput(mutation: OutboxMutation): SyncMutationInput {
  return {
    id: mutation.id,
    entity: mutation.entity,
    recordId: mutation.recordId,
    operation: mutation.operation,
    payload: mutation.payload,
    updatedAt: mutation.updatedAt,
    deletedAt: mutation.deletedAt
  };
}

export interface SyncMetaRecord {
  key: 'sync_state';
  lastPulledAt: number;
  lastSyncedAt: number | null;
}

export interface SyncRequest {
  clientMutations: SyncMutationInput[];
  lastPulledAt: number;
}

export interface SyncServerChange {
  entity: string;
  recordId: string;
  payload: Record<string, unknown>;
  updatedAt: number;
  deletedAt: number | null;
}

export interface SyncResponse {
  acceptedIds: string[];
  serverChanges: SyncServerChange[];
  serverTime: number;
}

export type SyncStatus = 'idle' | 'syncing' | 'synced' | 'offline' | 'unauthorized' | 'error';
