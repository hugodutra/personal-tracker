import Dexie, { type EntityTable } from 'dexie';
import type { OutboxMutation, SyncMetaRecord } from '../sync/types.ts';

export const DEFAULT_OFFLINE_DB_NAME = 'six-months-offline';

export class SixMonthsDb extends Dexie {
  outbox!: EntityTable<OutboxMutation, 'id'>;
  syncMeta!: EntityTable<SyncMetaRecord, 'key'>;

  constructor(name = DEFAULT_OFFLINE_DB_NAME) {
    super(name);
    this.version(1).stores({
      outbox: 'id, createdAt, entity, recordId',
      syncMeta: 'key'
    });
  }
}

export function createOfflineDb(name = DEFAULT_OFFLINE_DB_NAME): SixMonthsDb {
  return new SixMonthsDb(name);
}

let offlineDbSingleton: SixMonthsDb | null = null;

/** Lazy browser singleton so SSR imports never touch IndexedDB. */
export function getOfflineDb(): SixMonthsDb {
  if (!offlineDbSingleton) {
    offlineDbSingleton = createOfflineDb();
  }
  return offlineDbSingleton;
}
