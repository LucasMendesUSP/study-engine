import type {
  QuestionLog,
  Quote,
  SessionMode,
  UserPreferences,
  UserStats,
} from '../../../orchestrator/CONTRACTS';
import { db, type StudyEngineDB } from './schema';

export interface AtomicSessionCommitInput {
  packId: string;
  mode: SessionMode;
  todayLocal: string;
  quotes: Quote[];
  fallbackEndQuote: string;
  computeNextStats: (current: UserStats) => {
    stats: UserStats;
    completedQuote: Quote;
  };
}

function createDefaultUserStats(packId: string): UserStats {
  return {
    packId,
    sessionNumber: 0,
    currentStreak: 0,
    longestStreak: 0,
    lastCompletedDate: null,
    homeQuoteIndex: 0,
    endQuoteIndex: 0,
  };
}

export async function getOrInitUserStats(
  packId: string,
  database: StudyEngineDB = db
): Promise<UserStats> {
  return database.transaction('rw', database.userStats, async () => {
    const existing = await database.userStats.get(packId);
    if (existing) {
      return existing;
    }

    const initial = createDefaultUserStats(packId);
    await database.userStats.put(initial);
    return initial;
  });
}

export async function getOrInitUserPreferences(
  packId: string,
  defaultIncludeCalculations: boolean,
  database: StudyEngineDB = db
): Promise<UserPreferences> {
  return database.transaction('rw', database.userPreferences, async () => {
    const existing = await database.userPreferences.get(packId);
    if (existing) {
      return existing;
    }

    const initial: UserPreferences = {
      packId,
      includeCalculations: defaultIncludeCalculations,
    };
    await database.userPreferences.put(initial);
    return initial;
  });
}

export async function updateIncludeCalculations(
  packId: string,
  includeCalculations: boolean,
  database: StudyEngineDB = db
): Promise<UserPreferences> {
  const updated: UserPreferences = {
    packId,
    includeCalculations,
  };
  await database.userPreferences.put(updated);
  return updated;
}

export async function recordQuestionLog(
  entry: Omit<QuestionLog, 'id'>,
  database: StudyEngineDB = db
): Promise<number> {
  const id = await database.logs.add(entry);
  if (id === undefined) {
    throw new Error('Falha ao gravar QuestionLog no IndexedDB: id retornado indefinido.');
  }
  return id;
}

export async function getPackLogs(
  packId: string,
  database: StudyEngineDB = db
): Promise<QuestionLog[]> {
  return database.logs.where('packId').equals(packId).sortBy('timestamp');
}

export async function getSeenTopicIds(
  packId: string,
  database: StudyEngineDB = db
): Promise<Set<string>> {
  const logs = await database.logs.where('packId').equals(packId).toArray();
  const topicIds = new Set<string>();
  for (const log of logs) {
    topicIds.add(log.topicId);
  }
  return topicIds;
}

export async function commitSessionCompletionAtomic(
  input: AtomicSessionCommitInput,
  database: StudyEngineDB = db
): Promise<{ stats: UserStats; completedQuote: Quote }> {
  return database.transaction('rw', database.userStats, async () => {
    const existing = await database.userStats.get(input.packId);
    const current = existing ?? createDefaultUserStats(input.packId);
    const computed = input.computeNextStats(current);
    const nextStats: UserStats = {
      ...computed.stats,
      packId: input.packId,
    };
    await database.userStats.put(nextStats);
    return {
      stats: nextStats,
      completedQuote: computed.completedQuote,
    };
  });
}
