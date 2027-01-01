import { describe, expect, it, vi } from 'vitest';
import {
  parseSyncRequest,
  processSyncRequest,
  shouldAcceptIncoming,
  SyncValidationError,
  type SyncEntityHandler
} from '#lib/server/sync/lww.ts';
import type { SyncMutationInput, SyncRequest } from '#lib/sync/types.ts';
import { POST } from '../../../../src/routes/api/sync/+server.ts';

type PostEvent = Parameters<typeof POST>[0];

function createPostEvent(options: {
  body?: unknown;
  rawBody?: string;
  authenticated?: boolean;
}): PostEvent {
  const { body, rawBody, authenticated = true } = options;
  const serialized = rawBody ?? JSON.stringify(body ?? { clientMutations: [], lastPulledAt: 0 });

  const request = new Request('http://localhost/api/sync', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: serialized
  });

  const locals = authenticated
    ? {
        user: {
          id: 'user-1',
          email: 'hugo@example.com',
          name: 'Hugo',
          emailVerified: true,
          createdAt: new Date(),
          updatedAt: new Date(),
          image: null
        },
        session: {
          id: 'session-1',
          userId: 'user-1',
          token: 'token-1',
          expiresAt: new Date(Date.now() + 60_000),
          createdAt: new Date(),
          updatedAt: new Date(),
          ipAddress: null,
          userAgent: null
        }
      }
    : { user: null, session: null };

  return { request, locals } as unknown as PostEvent;
}

function makeMutation(overrides: Partial<SyncMutationInput> = {}): SyncMutationInput {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    entity: 'body_metric',
    recordId: 'metric-1',
    operation: 'upsert',
    payload: { weightKg: 82.4 },
    updatedAt: 1_700_000_000_000,
    deletedAt: null,
    ...overrides
  };
}

describe('shouldAcceptIncoming (per-record LWW)', () => {
  it('accepts when no existing record exists (existingUpdatedAt is null)', () => {
    expect(shouldAcceptIncoming(1_700_000_000_000, null)).toBe(true);
    expect(shouldAcceptIncoming(0, null)).toBe(true);
  });

  it('accepts when incoming timestamp is strictly greater than existing', () => {
    expect(shouldAcceptIncoming(2_000, 1_999)).toBe(true);
  });

  it('accepts when incoming timestamp equals existing (idempotent replay)', () => {
    expect(shouldAcceptIncoming(2_000, 2_000)).toBe(true);
  });

  it('rejects when incoming timestamp is older than existing', () => {
    expect(shouldAcceptIncoming(1_999, 2_000)).toBe(false);
  });
});

describe('parseSyncRequest', () => {
  it('parses a valid sync request and strips unknown properties', () => {
    const mutation = makeMutation();
    const parsed = parseSyncRequest({
      lastPulledAt: 1_700_000_000_000,
      clientMutations: [{ ...mutation, extraField: 'ignored' }],
      unexpectedTopLevel: true
    });

    expect(parsed).toEqual({
      lastPulledAt: 1_700_000_000_000,
      clientMutations: [mutation]
    });
  });

  it('accepts soft-delete mutations with non-negative integer deletedAt', () => {
    const mutation = makeMutation({
      operation: 'delete',
      payload: {},
      deletedAt: 1_700_000_000_500
    });

    const parsed = parseSyncRequest({
      lastPulledAt: 0,
      clientMutations: [mutation]
    });

    expect(parsed.clientMutations).toEqual([mutation]);
  });

  it.each([
    ['null body', null],
    ['array body', []],
    ['negative lastPulledAt', { lastPulledAt: -1, clientMutations: [] }],
    ['float lastPulledAt', { lastPulledAt: 12.5, clientMutations: [] }],
    ['NaN lastPulledAt', { lastPulledAt: Number.NaN, clientMutations: [] }],
    ['non-array clientMutations', { lastPulledAt: 0, clientMutations: {} }],
    ['empty id', { lastPulledAt: 0, clientMutations: [makeMutation({ id: '   ' })] }],
    ['empty entity', { lastPulledAt: 0, clientMutations: [makeMutation({ entity: '' })] }],
    ['empty recordId', { lastPulledAt: 0, clientMutations: [makeMutation({ recordId: '' })] }],
    [
      'invalid operation',
      {
        lastPulledAt: 0,
        clientMutations: [{ ...makeMutation(), operation: 'patch' }]
      }
    ],
    [
      'null payload',
      {
        lastPulledAt: 0,
        clientMutations: [{ ...makeMutation(), payload: null }]
      }
    ],
    [
      'array payload',
      {
        lastPulledAt: 0,
        clientMutations: [{ ...makeMutation(), payload: [1, 2] }]
      }
    ],
    [
      'negative updatedAt',
      {
        lastPulledAt: 0,
        clientMutations: [makeMutation({ updatedAt: -10 })]
      }
    ],
    [
      'float updatedAt',
      {
        lastPulledAt: 0,
        clientMutations: [makeMutation({ updatedAt: 100.5 })]
      }
    ],
    [
      'negative deletedAt',
      {
        lastPulledAt: 0,
        clientMutations: [makeMutation({ deletedAt: -1 })]
      }
    ],
    [
      'string deletedAt',
      {
        lastPulledAt: 0,
        clientMutations: [{ ...makeMutation(), deletedAt: '2026-01-01' }]
      }
    ]
  ])('rejects invalid input: %s', (_label, invalidBody) => {
    expect(() => parseSyncRequest(invalidBody)).toThrow(SyncValidationError);
  });
});

describe('processSyncRequest (persist-before-ack invariant)', () => {
  it('never acknowledges unhandled entities in Phase 3', async () => {
    const request: SyncRequest = {
      lastPulledAt: 0,
      clientMutations: [makeMutation()]
    };

    const result = await processSyncRequest(request, {});

    expect(result.acceptedIds).toEqual([]);
    expect(result.serverChanges).toEqual([]);
    expect(Number.isSafeInteger(result.serverTime)).toBe(true);
  });

  it('ignores prototype property names like __proto__ or toString when matching handlers', async () => {
    const request: SyncRequest = {
      lastPulledAt: 0,
      clientMutations: [
        makeMutation({ id: 'mut-proto', entity: '__proto__' }),
        makeMutation({ id: 'mut-tostring', entity: 'toString' }),
        makeMutation({ id: 'mut-ctor', entity: 'constructor' })
      ]
    };

    const result = await processSyncRequest(request, {});
    expect(result.acceptedIds).toEqual([]);
  });

  it('acknowledges a mutation only after a registered handler persists it using LWW', async () => {
    const store = new Map<string, { payload: Record<string, unknown>; updatedAt: number }>();
    const bodyMetricHandler: SyncEntityHandler = {
      applyMutation(mutation) {
        const existing = store.get(mutation.recordId);
        if (shouldAcceptIncoming(mutation.updatedAt, existing?.updatedAt ?? null)) {
          store.set(mutation.recordId, {
            payload: mutation.payload,
            updatedAt: mutation.updatedAt
          });
        }
        return true;
      }
    };

    const handled = makeMutation({
      id: 'mut-handled',
      entity: 'body_metric',
      recordId: 'metric-1',
      payload: { weightKg: 81.5 },
      updatedAt: 2_000
    });
    const stale = makeMutation({
      id: 'mut-stale',
      entity: 'body_metric',
      recordId: 'metric-1',
      payload: { weightKg: 99.0 },
      updatedAt: 1_500
    });
    const unhandled = makeMutation({
      id: 'mut-unhandled',
      entity: 'workout_session',
      recordId: 'session-1',
      updatedAt: 2_100
    });

    const result = await processSyncRequest(
      { lastPulledAt: 0, clientMutations: [handled, stale, unhandled] },
      { body_metric: bodyMetricHandler }
    );

    expect(result.acceptedIds).toEqual(['mut-handled', 'mut-stale']);
    expect(store.get('metric-1')).toEqual({
      payload: { weightKg: 81.5 },
      updatedAt: 2_000
    });
  });

  it('does not acknowledge when a handler returns false (unpersisted)', async () => {
    const refusingHandler: SyncEntityHandler = {
      applyMutation: vi.fn(() => false)
    };

    const result = await processSyncRequest(
      { lastPulledAt: 0, clientMutations: [makeMutation({ id: 'mut-refused' })] },
      { body_metric: refusingHandler }
    );

    expect(result.acceptedIds).toEqual([]);
  });
});

describe('POST /api/sync', () => {
  it('returns 401 with Cache-Control: no-store when unauthenticated', async () => {
    const response = await POST(createPostEvent({ authenticated: false }));

    expect(response.status).toBe(401);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(await response.json()).toEqual({ error: 'Unauthorized' });
  });

  it('returns 400 with Cache-Control: no-store for malformed JSON', async () => {
    const response = await POST(createPostEvent({ rawBody: '{not-json' }));

    expect(response.status).toBe(400);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    const data = (await response.json()) as { error: string };
    expect(data.error).toBeTruthy();
  });

  it.each([
    [
      'invalid operation',
      { lastPulledAt: 0, clientMutations: [{ ...makeMutation(), operation: 'update' }] }
    ],
    ['negative updatedAt', { lastPulledAt: 0, clientMutations: [makeMutation({ updatedAt: -5 })] }],
    [
      'non-object payload',
      { lastPulledAt: 0, clientMutations: [{ ...makeMutation(), payload: 'raw-string' }] }
    ]
  ])('returns 400 with Cache-Control: no-store for %s', async (_label, body) => {
    const response = await POST(createPostEvent({ body }));

    expect(response.status).toBe(400);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    const data = (await response.json()) as { error: string };
    expect(data.error).toBeTruthy();
  });

  it('returns 200 with acceptedIds: [] for unhandled Phase 3 entities and Cache-Control: no-store', async () => {
    const response = await POST(
      createPostEvent({
        body: {
          lastPulledAt: 1_700_000_000_000,
          clientMutations: [makeMutation()]
        }
      })
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    const data = (await response.json()) as {
      acceptedIds: string[];
      serverChanges: unknown[];
      serverTime: number;
    };
    expect(data.acceptedIds).toEqual([]);
    expect(data.serverChanges).toEqual([]);
    expect(Number.isSafeInteger(data.serverTime)).toBe(true);
  });
});
