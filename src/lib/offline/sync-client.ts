import { toSyncMutationInput, type SyncResponse } from '../sync/types.ts';
import type { SixMonthsDb } from './db.ts';
import {
  acknowledgeOutboxIds,
  countPendingOutbox,
  getSyncMeta,
  incrementOutboxAttempts,
  listPendingOutbox,
  saveSyncMeta
} from './outbox.ts';

export interface RunSyncOptions {
  fetchFn?: typeof fetch;
  isOnline?: () => boolean;
}

export type SyncRunResult =
  | {
      status: 'synced';
      acceptedCount: number;
      pendingCount: number;
      serverTime: number;
    }
  | {
      status: 'offline';
      pendingCount: number;
    }
  | {
      status: 'unauthorized';
      pendingCount: number;
    }
  | {
      status: 'error';
      httpStatus: number;
      pendingCount: number;
    };

export interface SyncTriggerTargets {
  win?: Pick<Window, 'addEventListener' | 'removeEventListener'> | null;
  doc?: Pick<Document, 'addEventListener' | 'removeEventListener' | 'visibilityState'> | null;
}

function defaultIsOnline(): boolean {
  return typeof navigator === 'undefined' ? true : navigator.onLine;
}

function isValidSyncResponse(value: unknown): value is SyncResponse {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }

  const candidate = value as Record<string, unknown>;
  if (
    !Array.isArray(candidate.acceptedIds) ||
    !candidate.acceptedIds.every((id) => typeof id === 'string')
  ) {
    return false;
  }

  if (!Array.isArray(candidate.serverChanges)) {
    return false;
  }

  return (
    typeof candidate.serverTime === 'number' &&
    Number.isSafeInteger(candidate.serverTime) &&
    candidate.serverTime >= 0
  );
}

/**
 * Executes a single offline-safe sync pass against `POST /api/sync`.
 *
 * Enforces the Offline + Auth Interaction Contract:
 * - Offline / network errors preserve the outbox and never navigate to `/login`.
 * - HTTP 401 pauses sync and preserves the outbox without incrementing retry attempts.
 * - HTTP 200 acknowledges only server-confirmed IDs that were sent in this request.
 * - Non-2xx (or malformed) responses preserve the outbox and increment retry attempts.
 */
export async function runSync(
  db: SixMonthsDb,
  options: RunSyncOptions = {}
): Promise<SyncRunResult> {
  const fetchFn = options.fetchFn ?? globalThis.fetch;
  const isOnline = options.isOnline ?? defaultIsOnline;

  const [pending, meta] = await Promise.all([listPendingOutbox(db), getSyncMeta(db)]);
  const pendingIds = pending.map((mutation) => mutation.id);

  if (!isOnline()) {
    return {
      status: 'offline',
      pendingCount: pending.length
    };
  }

  const clientMutations = pending.map(toSyncMutationInput);

  let response: Response;
  try {
    response = await fetchFn('/api/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        clientMutations,
        lastPulledAt: meta.lastPulledAt
      })
    });
  } catch {
    await incrementOutboxAttempts(db, pendingIds);
    return {
      status: 'offline',
      pendingCount: await countPendingOutbox(db)
    };
  }

  if (response.status === 401) {
    return {
      status: 'unauthorized',
      pendingCount: await countPendingOutbox(db)
    };
  }

  if (response.status === 200) {
    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      await incrementOutboxAttempts(db, pendingIds);
      return {
        status: 'error',
        httpStatus: response.status,
        pendingCount: await countPendingOutbox(db)
      };
    }

    if (!isValidSyncResponse(payload)) {
      await incrementOutboxAttempts(db, pendingIds);
      return {
        status: 'error',
        httpStatus: response.status,
        pendingCount: await countPendingOutbox(db)
      };
    }

    const sentIds = new Set(pendingIds);
    const confirmedAcceptedIds = payload.acceptedIds.filter((id) => sentIds.has(id));

    await acknowledgeOutboxIds(db, confirmedAcceptedIds);
    await saveSyncMeta(db, {
      lastPulledAt: payload.serverTime,
      lastSyncedAt: payload.serverTime
    });

    return {
      status: 'synced',
      acceptedCount: confirmedAcceptedIds.length,
      pendingCount: await countPendingOutbox(db),
      serverTime: payload.serverTime
    };
  }

  await incrementOutboxAttempts(db, pendingIds);
  return {
    status: 'error',
    httpStatus: response.status,
    pendingCount: await countPendingOutbox(db)
  };
}

/**
 * Attaches opportunistic sync triggers (`window` `online` and `document` `visibilitychange`
 * when returning to `'visible'`) without relying on the Web Background Sync API.
 * Returns a cleanup function that detaches both listeners.
 */
export function attachSyncTriggers(
  callback: () => void,
  targets: SyncTriggerTargets = {}
): () => void {
  const win =
    targets.win !== undefined ? targets.win : typeof window !== 'undefined' ? window : null;
  const doc =
    targets.doc !== undefined ? targets.doc : typeof document !== 'undefined' ? document : null;

  const handleOnline = (): void => {
    callback();
  };

  const handleVisibilityChange = (): void => {
    if (doc?.visibilityState === 'visible') {
      callback();
    }
  };

  win?.addEventListener('online', handleOnline);
  doc?.addEventListener('visibilitychange', handleVisibilityChange);

  return () => {
    win?.removeEventListener('online', handleOnline);
    doc?.removeEventListener('visibilitychange', handleVisibilityChange);
  };
}
