import type {
  DomainPack,
  Question,
  QuestionLog,
  ReviewRules,
  SessionMode,
  SessionType,
  UserStats,
} from '../../../orchestrator/CONTRACTS.ts';
import { getCurriculumStatus, getTopicOrderIndex } from './curriculum';

export interface ReviewCountdown {
  nextSessionNumber: number;
  nextSessionType: SessionType;
  sessionsUntilMicro: number;
  sessionsUntilMacro: number;
}

interface QuestionHistory {
  wrongCount: number;
  everCorrect: boolean;
  lastTimestamp: number;
  seen: boolean;
  answeredSessions: Set<number>;
  wrongSessions: Set<number>;
}

const DEFAULT_MACRO_BATCH_SIZE = 15;

/**
 * Resolves the session type for `S = currentSessionNumber + 1`.
 */
export function resolveSessionType(
  currentSessionNumber: number,
  reviewRules: ReviewRules,
  mode: SessionMode,
): SessionType {
  if (mode === 'calculation_only') {
    return 'normal';
  }

  const nextSessionNumber = currentSessionNumber + 1;
  if (reviewRules.macroInterval > 0 && nextSessionNumber % reviewRules.macroInterval === 0) {
    return 'macro_review';
  }
  if (reviewRules.microInterval > 0 && nextSessionNumber % reviewRules.microInterval === 0) {
    return 'micro_review';
  }
  return 'normal';
}

/**
 * Computes the next session type and remaining sessions until micro/macro reviews.
 */
export function getReviewCountdown(
  currentSessionNumber: number,
  reviewRules: ReviewRules,
): ReviewCountdown {
  const nextSessionNumber = currentSessionNumber + 1;
  const nextSessionType = resolveSessionType(currentSessionNumber, reviewRules, 'daily');

  const sessionsUntilMicro =
    reviewRules.microInterval > 0
      ? (reviewRules.microInterval - (nextSessionNumber % reviewRules.microInterval)) %
        reviewRules.microInterval
      : 0;

  const sessionsUntilMacro =
    reviewRules.macroInterval > 0
      ? (reviewRules.macroInterval - (nextSessionNumber % reviewRules.macroInterval)) %
        reviewRules.macroInterval
      : 0;

  return {
    nextSessionNumber,
    nextSessionType,
    sessionsUntilMicro,
    sessionsUntilMacro,
  };
}

function buildHistoryMap(packId: string, logs: QuestionLog[]): Map<string, QuestionHistory> {
  const historyByQuestion = new Map<string, QuestionHistory>();

  for (const log of logs) {
    if (log.packId !== packId) {
      continue;
    }

    let entry = historyByQuestion.get(log.questionId);
    if (entry === undefined) {
      entry = {
        wrongCount: 0,
        everCorrect: false,
        lastTimestamp: log.timestamp,
        seen: true,
        answeredSessions: new Set<number>(),
        wrongSessions: new Set<number>(),
      };
      historyByQuestion.set(log.questionId, entry);
    }

    if (log.timestamp > entry.lastTimestamp) {
      entry.lastTimestamp = log.timestamp;
    }
    entry.answeredSessions.add(log.sessionNumber);
    if (log.wasCorrect) {
      entry.everCorrect = true;
    } else {
      entry.wrongCount += 1;
      entry.wrongSessions.add(log.sessionNumber);
    }
  }

  return historyByQuestion;
}

function hasSessionInRange(sessions: ReadonlySet<number>, min: number, max: number): boolean {
  for (const session of sessions) {
    if (session >= min && session <= max) {
      return true;
    }
  }
  return false;
}

function compareByWrongDescThenRecency(
  a: Question,
  b: Question,
  historyByQuestion: ReadonlyMap<string, QuestionHistory>,
): number {
  const histA = historyByQuestion.get(a.id);
  const histB = historyByQuestion.get(b.id);
  const wrongA = histA?.wrongCount ?? 0;
  const wrongB = histB?.wrongCount ?? 0;

  if (wrongA !== wrongB) {
    return wrongB - wrongA;
  }

  const tsA = histA?.lastTimestamp ?? 0;
  const tsB = histB?.lastTimestamp ?? 0;
  if (tsA !== tsB) {
    return tsA - tsB;
  }

  if (a.id < b.id) return -1;
  if (a.id > b.id) return 1;
  return 0;
}

function compareByLastTimestampAsc(
  a: Question,
  b: Question,
  historyByQuestion: ReadonlyMap<string, QuestionHistory>,
): number {
  const tsA = historyByQuestion.get(a.id)?.lastTimestamp ?? 0;
  const tsB = historyByQuestion.get(b.id)?.lastTimestamp ?? 0;
  if (tsA !== tsB) {
    return tsA - tsB;
  }
  if (a.id < b.id) return -1;
  if (a.id > b.id) return 1;
  return 0;
}

/**
 * Filters a pack's questions according to session mode and calculation toggle.
 */
export function filterPoolByMode(
  questions: Question[],
  mode: SessionMode,
  includeCalculations: boolean,
): Question[] {
  if (mode === 'calculation_only') {
    return questions.filter((q) => q.requiresCalculation === true);
  }
  if (!includeCalculations) {
    return questions.filter((q) => q.requiresCalculation === false);
  }
  return [...questions];
}

function packByTimeBudget(
  candidates: Question[],
  budgetSeconds: number,
  maxCount?: number,
): Question[] {
  const selected: Question[] = [];
  let accumulatedSeconds = 0;

  for (const question of candidates) {
    if (maxCount !== undefined && selected.length >= maxCount) {
      break;
    }

    if (selected.length === 0) {
      selected.push(question);
      accumulatedSeconds += question.estimatedSeconds;
      continue;
    }

    if (accumulatedSeconds + question.estimatedSeconds <= budgetSeconds) {
      selected.push(question);
      accumulatedSeconds += question.estimatedSeconds;
    }
  }

  return selected;
}

/**
 * Selects the ordered batch of questions for a session based on mode, modular
 * review cadence, curriculum prerequisite DAG (when configured), time budget,
 * and `topicOrder ASC` -> `difficulty ASC` sorting.
 */
export function selectSessionBatch(
  pack: DomainPack,
  logs: QuestionLog[],
  stats: UserStats,
  mode: SessionMode,
  includeCalculations: boolean,
): { sessionType: SessionType; questions: Question[] } {
  const nextSessionNumber = stats.sessionNumber + 1;
  const sessionType = resolveSessionType(stats.sessionNumber, pack.config.reviewRules, mode);
  const pool = filterPoolByMode(pack.questions, mode, includeCalculations);

  if (pool.length === 0) {
    return { sessionType, questions: [] };
  }

  const historyByQuestion = buildHistoryMap(pack.config.packId, logs);
  const budgetSeconds = pack.config.targetSessionSeconds * pack.config.timeBudgetSlackFactor;
  const curriculum = pack.config.curriculum;
  const hasCurriculum = curriculum !== undefined && curriculum.topics.length > 0;

  const orderMap = hasCurriculum ? getTopicOrderIndex(pack) : new Map<string, number>();
  const statuses = hasCurriculum ? getCurriculumStatus(pack, logs, pool) : [];
  const unlockedTopicIds = hasCurriculum
    ? new Set(statuses.filter((s) => s.status !== 'locked').map((s) => s.topicId))
    : null;
  const poolIndexMap = new Map(pool.map((q, idx) => [q.id, idx]));

  const compareByCurriculumOrder = (a: Question, b: Question): number => {
    const orderA = orderMap.get(a.topicId) ?? Number.MAX_SAFE_INTEGER;
    const orderB = orderMap.get(b.topicId) ?? Number.MAX_SAFE_INTEGER;
    if (orderA !== orderB) {
      return orderA - orderB;
    }
    if (a.difficulty !== b.difficulty) {
      return a.difficulty - b.difficulty;
    }
    return (poolIndexMap.get(a.id) ?? 0) - (poolIndexMap.get(b.id) ?? 0);
  };

  const eligiblePool =
    unlockedTopicIds !== null
      ? (() => {
          const unlocked = pool.filter((q) => unlockedTopicIds.has(q.topicId));
          return unlocked.length > 0 ? unlocked : pool;
        })()
      : pool;

  const focusTopicId =
    hasCurriculum && curriculum?.focusSingleTopic === true
      ? (statuses.find((s) => s.status === 'in_progress' && s.hasQuestionsInPool)?.topicId ??
        null)
      : null;

  let packed: Question[];

  if (mode === 'calculation_only') {
    const sourcePool = hasCurriculum ? eligiblePool : pool;

    const withErrors = sourcePool
      .filter((q) => (historyByQuestion.get(q.id)?.wrongCount ?? 0) > 0)
      .sort((a, b) => compareByWrongDescThenRecency(a, b, historyByQuestion));

    let unseen = sourcePool.filter((q) => historyByQuestion.get(q.id) === undefined);
    if (focusTopicId !== null) {
      const focusedUnseen = unseen.filter((q) => q.topicId === focusTopicId);
      if (focusedUnseen.length > 0) {
        unseen = focusedUnseen;
      }
    }
    if (hasCurriculum) {
      unseen = [...unseen].sort(compareByCurriculumOrder);
    }

    const recycled = sourcePool
      .filter((q) => {
        const hist = historyByQuestion.get(q.id);
        return hist !== undefined && hist.wrongCount === 0;
      })
      .sort((a, b) => compareByLastTimestampAsc(a, b, historyByQuestion));

    packed = packByTimeBudget([...withErrors, ...unseen, ...recycled], budgetSeconds);
  } else if (sessionType === 'macro_review') {
    const windowMin = nextSessionNumber - (pack.config.reviewRules.macroInterval - 1);
    const windowMax = nextSessionNumber - 1;

    const inWindow = pool.filter((q) => {
      const hist = historyByQuestion.get(q.id);
      return hist !== undefined && hasSessionInRange(hist.answeredSessions, windowMin, windowMax);
    });

    let candidates: Question[];
    if (inWindow.length > 0) {
      candidates = inWindow.sort((a, b) => compareByWrongDescThenRecency(a, b, historyByQuestion));
    } else {
      const allSeen = pool.filter((q) => historyByQuestion.get(q.id) !== undefined);
      candidates =
        allSeen.length > 0
          ? allSeen.sort((a, b) => compareByWrongDescThenRecency(a, b, historyByQuestion))
          : hasCurriculum
            ? [...eligiblePool].sort(compareByCurriculumOrder)
            : pool;
    }

    const macroLimit = pack.config.reviewRules.macroBatchSize ?? DEFAULT_MACRO_BATCH_SIZE;
    packed = packByTimeBudget(candidates, budgetSeconds, macroLimit);
  } else if (sessionType === 'micro_review') {
    const windowMin = nextSessionNumber - (pack.config.reviewRules.microInterval - 1);
    const windowMax = nextSessionNumber - 1;

    const windowWrong = pool
      .filter((q) => {
        const hist = historyByQuestion.get(q.id);
        return hist !== undefined && hasSessionInRange(hist.wrongSessions, windowMin, windowMax);
      })
      .sort((a, b) => compareByWrongDescThenRecency(a, b, historyByQuestion));

    const windowWrongIds = new Set(windowWrong.map((q) => q.id));

    const seenFallback = pool
      .filter((q) => !windowWrongIds.has(q.id) && historyByQuestion.get(q.id) !== undefined)
      .sort((a, b) => compareByWrongDescThenRecency(a, b, historyByQuestion));

    const unseenSource = hasCurriculum ? eligiblePool : pool;
    let unseenFallback = unseenSource.filter((q) => historyByQuestion.get(q.id) === undefined);
    if (hasCurriculum) {
      unseenFallback = [...unseenFallback].sort(compareByCurriculumOrder);
    }

    packed = packByTimeBudget(
      [...windowWrong, ...seenFallback, ...unseenFallback],
      budgetSeconds,
    );
  } else if (hasCurriculum) {
    let unseen = eligiblePool.filter((q) => historyByQuestion.get(q.id) === undefined);
    let unmasteredSeen = eligiblePool.filter((q) => {
      const hist = historyByQuestion.get(q.id);
      return hist !== undefined && !hist.everCorrect;
    });

    if (focusTopicId !== null) {
      const focusedUnseen = unseen.filter((q) => q.topicId === focusTopicId);
      const focusedUnmastered = unmasteredSeen.filter((q) => q.topicId === focusTopicId);
      if (focusedUnseen.length > 0 || focusedUnmastered.length > 0) {
        unseen = focusedUnseen;
        unmasteredSeen = focusedUnmastered;
      }
    }

    unseen = [...unseen].sort(compareByCurriculumOrder);
    unmasteredSeen = [...unmasteredSeen].sort(compareByCurriculumOrder);

    const recycled = eligiblePool
      .filter((q) => {
        const hist = historyByQuestion.get(q.id);
        return hist !== undefined && hist.everCorrect;
      })
      .sort((a, b) => compareByLastTimestampAsc(a, b, historyByQuestion));

    packed = packByTimeBudget([...unseen, ...unmasteredSeen, ...recycled], budgetSeconds);
  } else {
    const unseen = pool.filter((q) => historyByQuestion.get(q.id) === undefined);
    const seen = pool
      .filter((q) => historyByQuestion.get(q.id) !== undefined)
      .sort((a, b) => compareByLastTimestampAsc(a, b, historyByQuestion));

    packed = packByTimeBudget([...unseen, ...seen], budgetSeconds);
  }

  const questions =
    hasCurriculum && sessionType === 'normal'
      ? [...packed].sort((a, b) => {
          const histA = historyByQuestion.get(a.id);
          const histB = historyByQuestion.get(b.id);
          const masteredA = histA?.everCorrect === true ? 1 : 0;
          const masteredB = histB?.everCorrect === true ? 1 : 0;
          if (masteredA !== masteredB) {
            return masteredA - masteredB;
          }
          return compareByCurriculumOrder(a, b);
        })
      : [...packed].sort((a, b) => {
          if (a.difficulty !== b.difficulty) {
            return a.difficulty - b.difficulty;
          }
          if (hasCurriculum) {
            return (
              (orderMap.get(a.topicId) ?? Number.MAX_SAFE_INTEGER) -
              (orderMap.get(b.topicId) ?? Number.MAX_SAFE_INTEGER)
            );
          }
          return 0;
        });

  return { sessionType, questions };
}
