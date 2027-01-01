import type {
  SyncMutationInput,
  SyncOperation,
  SyncRequest,
  SyncResponse,
  SyncServerChange
} from '#lib/sync/types.ts';

export class SyncValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SyncValidationError';
  }
}

export interface SyncEntityHandler {
  /**
   * Persists a single client mutation using per-record LWW (`shouldAcceptIncoming`).
   * Returns `true` only after durable persistence (or LWW resolution against stored state)
   * so `mutation.id` may be safely acknowledged in `acceptedIds`.
   */
  applyMutation(mutation: SyncMutationInput): boolean | Promise<boolean>;
  /**
   * Optional hook returning server records updated after `lastPulledAt`.
   */
  pullChanges?(lastPulledAt: number): SyncServerChange[] | Promise<SyncServerChange[]>;
}

/**
 * Per-record Last-Write-Wins predicate.
 * Accepts when no record exists on the server or the incoming timestamp is at least as recent.
 */
export function shouldAcceptIncoming(
  incomingUpdatedAt: number,
  existingUpdatedAt: number | null
): boolean {
  return existingUpdatedAt === null || incomingUpdatedAt >= existingUpdatedAt;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function isNonNegativeSafeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isSyncOperation(value: unknown): value is SyncOperation {
  return value === 'upsert' || value === 'delete';
}

function parseMutation(value: unknown, index: number): SyncMutationInput {
  if (!isPlainObject(value)) {
    throw new SyncValidationError(`clientMutations[${index}] must be a plain object`);
  }

  if (!isNonEmptyString(value.id)) {
    throw new SyncValidationError(`clientMutations[${index}].id must be a non-empty string`);
  }

  if (!isNonEmptyString(value.entity)) {
    throw new SyncValidationError(`clientMutations[${index}].entity must be a non-empty string`);
  }

  if (!isNonEmptyString(value.recordId)) {
    throw new SyncValidationError(`clientMutations[${index}].recordId must be a non-empty string`);
  }

  if (!isSyncOperation(value.operation)) {
    throw new SyncValidationError(
      `clientMutations[${index}].operation must be "upsert" or "delete"`
    );
  }

  if (!isPlainObject(value.payload)) {
    throw new SyncValidationError(`clientMutations[${index}].payload must be a plain object`);
  }

  if (!isNonNegativeSafeInteger(value.updatedAt)) {
    throw new SyncValidationError(
      `clientMutations[${index}].updatedAt must be a non-negative safe integer`
    );
  }

  if (value.deletedAt !== null && !isNonNegativeSafeInteger(value.deletedAt)) {
    throw new SyncValidationError(
      `clientMutations[${index}].deletedAt must be null or a non-negative safe integer`
    );
  }

  return {
    id: value.id,
    entity: value.entity,
    recordId: value.recordId,
    operation: value.operation,
    payload: value.payload,
    updatedAt: value.updatedAt,
    deletedAt: value.deletedAt
  };
}

/**
 * Strictly validates an untrusted `POST /api/sync` request body and returns
 * a sanitized `SyncRequest` containing only allowlisted fields.
 */
export function parseSyncRequest(body: unknown): SyncRequest {
  if (!isPlainObject(body)) {
    throw new SyncValidationError('Sync request body must be a JSON object');
  }

  if (!isNonNegativeSafeInteger(body.lastPulledAt)) {
    throw new SyncValidationError('lastPulledAt must be a non-negative safe integer');
  }

  if (!Array.isArray(body.clientMutations)) {
    throw new SyncValidationError('clientMutations must be an array');
  }

  const clientMutations = body.clientMutations.map((entry, index) => parseMutation(entry, index));

  return {
    clientMutations,
    lastPulledAt: body.lastPulledAt
  };
}

/**
 * Processes a validated sync request enforcing the persist-before-ack invariant:
 * a mutation ID is appended to `acceptedIds` only after a registered entity handler
 * persists it. Unhandled entities are never acknowledged, preventing silent data loss.
 */
export async function processSyncRequest(
  request: SyncRequest,
  handlers: Record<string, SyncEntityHandler> = {}
): Promise<SyncResponse> {
  const acceptedIds: string[] = [];
  const serverChanges: SyncServerChange[] = [];

  for (const mutation of request.clientMutations) {
    if (!Object.hasOwn(handlers, mutation.entity)) {
      continue;
    }

    const handler = handlers[mutation.entity];
    const persisted = await handler.applyMutation(mutation);
    if (persisted) {
      acceptedIds.push(mutation.id);
    }
  }

  for (const entity of Object.keys(handlers)) {
    const handler = handlers[entity];
    if (handler.pullChanges) {
      const changes = await handler.pullChanges(request.lastPulledAt);
      serverChanges.push(...changes);
    }
  }

  return {
    acceptedIds,
    serverChanges,
    serverTime: Date.now()
  };
}
