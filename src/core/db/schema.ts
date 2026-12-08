import Dexie, { type EntityTable } from 'dexie';
import type {
  DomainPack,
  QuestionLog,
  UserPreferences,
  UserStats,
} from '../../../orchestrator/CONTRACTS';

export interface StoredCustomPack {
  packId: string;
  importedAt: number;
  pack: DomainPack;
}

export interface AppMetaRecord {
  key: string;
  value: string;
}

export class StudyEngineDB extends Dexie {
  userStats!: EntityTable<UserStats, 'packId'>;
  logs!: EntityTable<QuestionLog, 'id'>;
  userPreferences!: EntityTable<UserPreferences, 'packId'>;
  customPacks!: EntityTable<StoredCustomPack, 'packId'>;
  appMeta!: EntityTable<AppMetaRecord, 'key'>;

  constructor(name = 'study-engine-db') {
    super(name);
    this.version(1).stores({
      userStats: '&packId',
      logs: '++id, packId, [packId+questionId], [packId+topicId], [packId+sessionNumber], [packId+timestamp]',
      userPreferences: '&packId',
      customPacks: '&packId',
      appMeta: '&key',
    });
  }
}

export function createStudyEngineDB(name = 'study-engine-db'): StudyEngineDB {
  return new StudyEngineDB(name);
}

export const db: StudyEngineDB = createStudyEngineDB();
