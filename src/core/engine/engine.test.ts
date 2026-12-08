import 'fake-indexeddb/auto';
import Dexie, { type EntityTable } from 'dexie';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  DomainPack,
  Question,
  QuestionLog,
  Quote,
  TopicPrimer,
  UserStats,
} from '../../../orchestrator/CONTRACTS.ts';
import {
  SessionController,
  acknowledgeFeedbackState,
  computeUpdatedStreak,
  confirmPrimerState,
  diffInCalendarDays,
  filterPoolByMode,
  filterQuotesByPlacement,
  formatLocalDate,
  getCurriculumStatus,
  getLast7DaysStatus,
  getReviewCountdown,
  getVisualStreak,
  markFinishedState,
  resolveSessionType,
  selectCircularQuote,
  selectSessionBatch,
  setFormulaDrawerOpen,
  shouldShowPrimer,
  shuffleOptionIds,
  startSessionState,
  submitAnswerState,
  type AtomicSessionCommitInput,
  type SessionPersistenceAdapter,
} from './index';

class TestEngineDB extends Dexie {
  userStats!: EntityTable<UserStats, 'packId'>;
  logs!: EntityTable<QuestionLog, 'id'>;

  constructor(name: string) {
    super(name);
    this.version(1).stores({
      userStats: '&packId',
      logs: '++id, packId, [packId+questionId], [packId+topicId], [packId+sessionNumber], [packId+timestamp]',
    });
  }
}

function createDexieAdapter(db: TestEngineDB): {
  adapter: SessionPersistenceAdapter;
  commitCalls: () => number;
} {
  let commitCount = 0;

  const adapter: SessionPersistenceAdapter = {
    async getOrInitUserStats(packId: string): Promise<UserStats> {
      const existing = await db.userStats.get(packId);
      if (existing !== undefined) {
        return existing;
      }
      const initial: UserStats = {
        packId,
        sessionNumber: 0,
        currentStreak: 0,
        longestStreak: 0,
        lastCompletedDate: null,
        homeQuoteIndex: 0,
        endQuoteIndex: 0,
      };
      await db.userStats.put(initial);
      return initial;
    },

    async getPackLogs(packId: string): Promise<QuestionLog[]> {
      return db.logs.where('packId').equals(packId).toArray();
    },

    async getSeenTopicIds(packId: string): Promise<Set<string>> {
      const logs = await db.logs.where('packId').equals(packId).toArray();
      return new Set(logs.map((l) => l.topicId));
    },

    async recordQuestionLog(entry: Omit<QuestionLog, 'id'>): Promise<number> {
      const id = await db.logs.add(entry as QuestionLog);
      return id ?? 0;
    },

    async commitSessionCompletionAtomic(
      input: AtomicSessionCommitInput,
    ): Promise<{ stats: UserStats; completedQuote: Quote }> {
      commitCount += 1;
      return db.transaction('rw', db.userStats, async () => {
        const existing = await db.userStats.get(input.packId);
        const current: UserStats = existing ?? {
          packId: input.packId,
          sessionNumber: 0,
          currentStreak: 0,
          longestStreak: 0,
          lastCompletedDate: null,
          homeQuoteIndex: 0,
          endQuoteIndex: 0,
        };
        const result = input.computeNextStats(current);
        await db.userStats.put(result.stats);
        return result;
      });
    },
  };

  return {
    adapter,
    commitCalls: () => commitCount,
  };
}

function makeQuestion(
  id: string,
  overrides: Partial<Question> = {},
): Question {
  return {
    id,
    subjectId: 'subj_a',
    topicId: 'topic_1',
    difficulty: 1,
    estimatedSeconds: 60,
    requiresCalculation: false,
    statement: `Question ${id}`,
    options: [
      { id: 'a', text: 'Option A', wrongExplanation: null },
      { id: 'b', text: 'Option B', wrongExplanation: 'Why B is wrong' },
      { id: 'c', text: 'Option C', wrongExplanation: 'Why C is wrong' },
      { id: 'd', text: 'Option D', wrongExplanation: 'Why D is wrong' },
    ],
    correctOptionId: 'a',
    correctExplanation: {
      summary: 'A is right because...',
    },
    ...overrides,
  };
}

function makePrimer(topicId: string): TopicPrimer {
  return {
    topicId,
    subjectId: 'subj_a',
    title: `Primer for ${topicId}`,
    practicalIntuition: 'Intuition.',
    visual: { type: 'none' },
    keyAnchors: ['Anchor 1', 'Anchor 2', 'Anchor 3'],
  };
}

function makePack(overrides: {
  questions?: Question[];
  primers?: Record<string, TopicPrimer>;
  quotes?: Quote[];
  targetSessionSeconds?: number;
  timeBudgetSlackFactor?: number;
  microInterval?: number;
  macroInterval?: number;
  macroBatchSize?: number;
  fallbackEndQuote?: string;
} = {}): DomainPack {
  const reviewRules = {
    microInterval: overrides.microInterval ?? 5,
    macroInterval: overrides.macroInterval ?? 30,
    ...(overrides.macroBatchSize !== undefined
      ? { macroBatchSize: overrides.macroBatchSize }
      : {}),
  };

  return {
    config: {
      packId: 'test_pack',
      version: '1.0.0',
      title: 'Test Pack',
      targetSessionSeconds: overrides.targetSessionSeconds ?? 300,
      timeBudgetSlackFactor: overrides.timeBudgetSlackFactor ?? 1.0,
      reviewRules,
      homeAppearance: {
        showMotivationalHeader: true,
        backgroundImage: null,
        backgroundOpacity: 0.15,
        backgroundBlendMode: 'normal',
        defaultIncludeCalculations: false,
        fallbackEndQuote: overrides.fallbackEndQuote ?? 'Fallback end quote',
      },
      subjects: {
        subj_a: {
          name: 'Subject A',
          primaryHex: '#111111',
          surfaceHex: '#f8fafc',
          borderHex: '#cbd5e1',
          textOnSurfaceHex: '#0f172a',
        },
      },
    },
    primers: overrides.primers ?? {},
    formulas: {},
    questions: overrides.questions ?? [
      makeQuestion('q1', { difficulty: 1 }),
      makeQuestion('q2', { difficulty: 2 }),
      makeQuestion('q3', { difficulty: 3 }),
    ],
    quotes: overrides.quotes ?? [
      { id: 'eq1', order: 1, placement: 'end_session', text: 'End 1' },
      { id: 'eq2', order: 2, placement: 'any', text: 'Any 2' },
      { id: 'hq1', order: 1, placement: 'home', text: 'Home 1' },
    ],
  };
}

function makeStats(overrides: Partial<UserStats> = {}): UserStats {
  return {
    packId: 'test_pack',
    sessionNumber: 0,
    currentStreak: 0,
    longestStreak: 0,
    lastCompletedDate: null,
    homeQuoteIndex: 0,
    endQuoteIndex: 0,
    ...overrides,
  };
}

describe('streak calculations', () => {
  it('formats local date as YYYY-MM-DD and computes DST-immune calendar day diffs', () => {
    const localDate = new Date(2026, 2, 8, 23, 55, 0);
    expect(formatLocalDate(localDate)).toBe('2026-03-08');

    // Across DST transition / month / leap-year boundaries
    expect(diffInCalendarDays('2026-03-09', '2026-03-08')).toBe(1);
    expect(diffInCalendarDays('2024-03-01', '2024-02-28')).toBe(2);
    expect(diffInCalendarDays('2026-01-01', '2025-12-31')).toBe(1);
  });

  it('handles null, ΔD = 0, ΔD = 1, ΔD > 1 and longestStreak updates', () => {
    const first = computeUpdatedStreak(makeStats(), '2026-12-01');
    expect(first).toEqual({
      currentStreak: 1,
      longestStreak: 1,
      lastCompletedDate: '2026-12-01',
    });

    const sameDay = computeUpdatedStreak(
      makeStats({ ...first, longestStreak: 4, currentStreak: 2 }),
      '2026-12-01',
    );
    expect(sameDay).toEqual({
      currentStreak: 2,
      longestStreak: 4,
      lastCompletedDate: '2026-12-01',
    });

    const nextDay = computeUpdatedStreak(
      makeStats({ currentStreak: 4, longestStreak: 4, lastCompletedDate: '2026-12-01' }),
      '2026-12-02',
    );
    expect(nextDay).toEqual({
      currentStreak: 5,
      longestStreak: 5,
      lastCompletedDate: '2026-12-02',
    });

    const broken = computeUpdatedStreak(
      makeStats({ currentStreak: 5, longestStreak: 5, lastCompletedDate: '2026-12-02' }),
      '2026-12-05',
    );
    expect(broken).toEqual({
      currentStreak: 1,
      longestStreak: 5,
      lastCompletedDate: '2026-12-05',
    });
  });

  it('resets visual streak to 0 when ΔD > 1 and keeps currentStreak otherwise', () => {
    const stats = makeStats({
      currentStreak: 4,
      longestStreak: 4,
      lastCompletedDate: '2026-12-05',
    });

    expect(getVisualStreak(stats, '2026-12-05')).toBe(4);
    expect(getVisualStreak(stats, '2026-12-06')).toBe(4);
    expect(getVisualStreak(stats, '2026-12-07')).toBe(0);
    expect(getVisualStreak(makeStats(), '2026-12-07')).toBe(0);
  });

  it('builds 7-day activity strip combining active streak and pack-scoped logs', () => {
    const stats = makeStats({
      packId: 'test_pack',
      currentStreak: 2,
      longestStreak: 2,
      lastCompletedDate: '2026-12-07',
    });
    const logs: QuestionLog[] = [
      {
        packId: 'test_pack',
        questionId: 'q1',
        topicId: 't1',
        sessionNumber: 1,
        sessionMode: 'daily',
        wasCorrect: true,
        timestamp: new Date(2026, 11, 2, 10, 0, 0).getTime(), // 2026-12-02
      },
      {
        packId: 'other_pack',
        questionId: 'q9',
        topicId: 't9',
        sessionNumber: 1,
        sessionMode: 'daily',
        wasCorrect: true,
        timestamp: new Date(2026, 11, 3, 10, 0, 0).getTime(), // isolated out
      },
    ];

    const days = getLast7DaysStatus(stats, logs, '2026-12-07');
    expect(days).toHaveLength(7);
    expect(days.map((d) => d.dateLocal)).toEqual([
      '2026-12-01',
      '2026-12-02',
      '2026-12-03',
      '2026-12-04',
      '2026-12-05',
      '2026-12-06',
      '2026-12-07',
    ]);
    expect(days.map((d) => d.completed)).toEqual([
      false,
      true,
      false,
      false,
      false,
      true,
      true,
    ]);
    expect(days[6]?.isToday).toBe(true);
    expect(days[5]?.isToday).toBe(false);
  });
});

describe('circular quotes', () => {
  it('filters by placement including any, sorts by order ASC then id, and wraps modulo', () => {
    const quotes: Quote[] = [
      { id: 'b', order: 2, placement: 'end_session', text: 'Second B' },
      { id: 'a', order: 2, placement: 'any', text: 'Second A' },
      { id: 'h', order: 1, placement: 'home', text: 'Home Only' },
      { id: 'first', order: 1, placement: 'end_session', text: 'First End' },
    ];

    const endFiltered = filterQuotesByPlacement(quotes, 'end_session');
    expect(endFiltered.map((q) => q.id)).toEqual(['first', 'a', 'b']);

    const r0 = selectCircularQuote(quotes, 'end_session', 0, 'Fallback');
    expect(r0.quote.id).toBe('first');
    expect(r0.nextIndex).toBe(1);

    const r2 = selectCircularQuote(quotes, 'end_session', 2, 'Fallback');
    expect(r2.quote.id).toBe('b');
    expect(r2.nextIndex).toBe(0);

    const rOverflow = selectCircularQuote(quotes, 'end_session', 4, 'Fallback');
    expect(rOverflow.quote.id).toBe('a');
    expect(rOverflow.nextIndex).toBe(2);

    const rNegative = selectCircularQuote(quotes, 'end_session', -1, 'Fallback');
    expect(rNegative.quote.id).toBe('b');
    expect(rNegative.nextIndex).toBe(0);
  });

  it('returns deterministic fallback quote when filtered quotes are empty', () => {
    const homeOnly: Quote[] = [{ id: 'h1', order: 1, placement: 'home', text: 'Home' }];
    const res = selectCircularQuote(homeOnly, 'end_session', 3, 'Keep going!');
    expect(res.quote).toEqual({
      id: '__fallback_end_session__',
      order: 0,
      placement: 'end_session',
      text: 'Keep going!',
    });
    expect(res.nextIndex).toBe(0);
  });
});

describe('session selection, modular cadence, budget & difficulty sort', () => {
  it('resolves session types for mod 5, mod 30, normal, and calculation_only', () => {
    const rules = { microInterval: 5, macroInterval: 30, macroBatchSize: 15 };

    expect(resolveSessionType(0, rules, 'daily')).toBe('normal');
    expect(resolveSessionType(4, rules, 'daily')).toBe('micro_review');
    expect(resolveSessionType(29, rules, 'daily')).toBe('macro_review');
    expect(resolveSessionType(4, rules, 'calculation_only')).toBe('normal');
    expect(resolveSessionType(29, rules, 'calculation_only')).toBe('normal');

    expect(getReviewCountdown(0, rules)).toEqual({
      nextSessionNumber: 1,
      nextSessionType: 'normal',
      sessionsUntilMicro: 4,
      sessionsUntilMacro: 29,
    });
    expect(getReviewCountdown(4, rules)).toEqual({
      nextSessionNumber: 5,
      nextSessionType: 'micro_review',
      sessionsUntilMicro: 0,
      sessionsUntilMacro: 25,
    });
    expect(getReviewCountdown(29, rules)).toEqual({
      nextSessionNumber: 30,
      nextSessionType: 'macro_review',
      sessionsUntilMicro: 0,
      sessionsUntilMacro: 0,
    });
  });

  it('enforces requiresCalculation filter, time budget with min 1 question, and stable difficulty ASC sort', () => {
    const questions = [
      makeQuestion('q_hard_concept', {
        difficulty: 3,
        estimatedSeconds: 80,
        requiresCalculation: false,
      }),
      makeQuestion('q_calc', {
        difficulty: 1,
        estimatedSeconds: 60,
        requiresCalculation: true,
      }),
      makeQuestion('q_easy_concept_1', {
        difficulty: 1,
        estimatedSeconds: 80,
        requiresCalculation: false,
      }),
      makeQuestion('q_easy_concept_2', {
        difficulty: 1,
        estimatedSeconds: 80,
        requiresCalculation: false,
      }),
      makeQuestion('q_too_long', {
        difficulty: 2,
        estimatedSeconds: 200,
        requiresCalculation: false,
      }),
    ];

    const pack = makePack({
      questions,
      targetSessionSeconds: 200,
      timeBudgetSlackFactor: 1.0, // budget = 200s -> q_hard(80) + q_easy_1(80) = 160 <= 200 (q_easy_2 would be 240)
    });

    const dailyNoCalc = selectSessionBatch(pack, [], makeStats(), 'daily', false);
    expect(dailyNoCalc.sessionType).toBe('normal');
    //q_calc excluded; q_hard_concept (80) + q_easy_concept_1 (80) = 160 <= 200, sorted difficulty ASC -> q_easy_1 then q_hard
    expect(dailyNoCalc.questions.map((q) => q.id)).toEqual([
      'q_easy_concept_1',
      'q_hard_concept',
    ]);

    const calcOnly = selectSessionBatch(pack, [], makeStats(), 'calculation_only', false);
    expect(calcOnly.sessionType).toBe('normal');
    expect(calcOnly.questions.map((q) => q.id)).toEqual(['q_calc']);

    // Guarantees at least 1 question even when single question exceeds budget
    const tinyBudgetPack = makePack({
      questions: [makeQuestion('q_big', { estimatedSeconds: 500 })],
      targetSessionSeconds: 100,
      timeBudgetSlackFactor: 0.75,
    });
    const minOne = selectSessionBatch(tinyBudgetPack, [], makeStats(), 'daily', true);
    expect(minOne.questions.map((q) => q.id)).toEqual(['q_big']);
  });

  it('recycles seen questions by lastTimestamp ASC when unseen bank is exhausted', () => {
    const questions = [
      makeQuestion('q1', { difficulty: 2, estimatedSeconds: 60 }),
      makeQuestion('q2', { difficulty: 1, estimatedSeconds: 60 }),
      makeQuestion('q3', { difficulty: 3, estimatedSeconds: 60 }),
    ];
    const pack = makePack({
      questions,
      targetSessionSeconds: 120,
      timeBudgetSlackFactor: 1.0,
    });

    const logs: QuestionLog[] = [
      {
        packId: 'test_pack',
        questionId: 'q1',
        topicId: 'topic_1',
        sessionNumber: 1,
        sessionMode: 'daily',
        wasCorrect: true,
        timestamp: 3000,
      },
      {
        packId: 'test_pack',
        questionId: 'q2',
        topicId: 'topic_1',
        sessionNumber: 1,
        sessionMode: 'daily',
        wasCorrect: true,
        timestamp: 1000,
      },
      {
        packId: 'test_pack',
        questionId: 'q3',
        topicId: 'topic_1',
        sessionNumber: 2,
        sessionMode: 'daily',
        wasCorrect: true,
        timestamp: 2000,
      },
    ];

    const res = selectSessionBatch(
      pack,
      logs,
      makeStats({ sessionNumber: 2 }),
      'daily',
      true,
    );
    // Oldest two are q2 (1000, diff 1) and q3 (2000, diff 3)
    expect(res.questions.map((q) => q.id)).toEqual(['q2', 'q3']);
  });

  it('selects micro_review (mod 5) from wrong answers in [S-4, S-1] by W_e DESC and completes with seen', () => {
    const questions = [
      makeQuestion('q_win_2err', { difficulty: 3, estimatedSeconds: 60 }),
      makeQuestion('q_win_1err', { difficulty: 1, estimatedSeconds: 60 }),
      makeQuestion('q_old_seen', { difficulty: 2, estimatedSeconds: 60 }),
      makeQuestion('q_unseen', { difficulty: 1, estimatedSeconds: 60 }),
    ];
    const pack = makePack({
      questions,
      targetSessionSeconds: 180,
      timeBudgetSlackFactor: 1.0,
    });

    const logs: QuestionLog[] = [
      // S=5 -> window [1, 4]
      {
        packId: 'test_pack',
        questionId: 'q_win_1err',
        topicId: 'topic_1',
        sessionNumber: 2,
        sessionMode: 'daily',
        wasCorrect: false,
        timestamp: 200,
      },
      {
        packId: 'test_pack',
        questionId: 'q_win_2err',
        topicId: 'topic_1',
        sessionNumber: 1,
        sessionMode: 'daily',
        wasCorrect: false,
        timestamp: 100,
      },
      {
        packId: 'test_pack',
        questionId: 'q_win_2err',
        topicId: 'topic_1',
        sessionNumber: 3,
        sessionMode: 'daily',
        wasCorrect: false,
        timestamp: 300,
      },
      {
        packId: 'test_pack',
        questionId: 'q_old_seen',
        topicId: 'topic_1',
        sessionNumber: 4,
        sessionMode: 'daily',
        wasCorrect: true,
        timestamp: 400,
      },
    ];

    const res = selectSessionBatch(
      pack,
      logs,
      makeStats({ sessionNumber: 4 }),
      'daily',
      true,
    );
    expect(res.sessionType).toBe('micro_review');
    // Selected: q_win_2err (diff 3), q_win_1err (diff 1), q_old_seen (diff 2) -> sorted diff ASC
    expect(res.questions.map((q) => q.id)).toEqual([
      'q_win_1err',
      'q_old_seen',
      'q_win_2err',
    ]);
  });

  it('selects macro_review (mod 30) sorted by W_e DESC, capped by macroBatchSize and budget', () => {
    const questions = [
      makeQuestion('q_1err', { difficulty: 1, estimatedSeconds: 50 }),
      makeQuestion('q_3err', { difficulty: 3, estimatedSeconds: 50 }),
      makeQuestion('q_2err', { difficulty: 2, estimatedSeconds: 50 }),
      makeQuestion('q_0err', { difficulty: 1, estimatedSeconds: 50 }),
    ];
    const pack = makePack({
      questions,
      targetSessionSeconds: 500,
      timeBudgetSlackFactor: 1.0,
      macroBatchSize: 2,
    });

    const logs: QuestionLog[] = [
      {
        packId: 'test_pack',
        questionId: 'q_1err',
        topicId: 'topic_1',
        sessionNumber: 10,
        sessionMode: 'daily',
        wasCorrect: false,
        timestamp: 100,
      },
      {
        packId: 'test_pack',
        questionId: 'q_2err',
        topicId: 'topic_1',
        sessionNumber: 11,
        sessionMode: 'daily',
        wasCorrect: false,
        timestamp: 110,
      },
      {
        packId: 'test_pack',
        questionId: 'q_2err',
        topicId: 'topic_1',
        sessionNumber: 12,
        sessionMode: 'daily',
        wasCorrect: false,
        timestamp: 120,
      },
      {
        packId: 'test_pack',
        questionId: 'q_3err',
        topicId: 'topic_1',
        sessionNumber: 13,
        sessionMode: 'daily',
        wasCorrect: false,
        timestamp: 130,
      },
      {
        packId: 'test_pack',
        questionId: 'q_3err',
        topicId: 'topic_1',
        sessionNumber: 14,
        sessionMode: 'daily',
        wasCorrect: false,
        timestamp: 140,
      },
      {
        packId: 'test_pack',
        questionId: 'q_3err',
        topicId: 'topic_1',
        sessionNumber: 15,
        sessionMode: 'daily',
        wasCorrect: false,
        timestamp: 150,
      },
      {
        packId: 'test_pack',
        questionId: 'q_0err',
        topicId: 'topic_1',
        sessionNumber: 20,
        sessionMode: 'daily',
        wasCorrect: true,
        timestamp: 200,
      },
    ];

    const res = selectSessionBatch(
      pack,
      logs,
      makeStats({ sessionNumber: 29 }),
      'daily',
      true,
    );
    expect(res.sessionType).toBe('macro_review');
    // Top 2 by W_e DESC: q_3err (diff 3), q_2err (diff 2) -> sorted diff ASC
    expect(res.questions.map((q) => q.id)).toEqual(['q_2err', 'q_3err']);
  });

  it('prioritizes calculation questions with W_e > 0 then unseen then recycled in calculation_only mode', () => {
    const questions = [
      makeQuestion('calc_seen_ok', {
        requiresCalculation: true,
        difficulty: 1,
        estimatedSeconds: 50,
      }),
      makeQuestion('calc_unseen', {
        requiresCalculation: true,
        difficulty: 2,
        estimatedSeconds: 50,
      }),
      makeQuestion('calc_err', {
        requiresCalculation: true,
        difficulty: 3,
        estimatedSeconds: 50,
      }),
      makeQuestion('concept_err', {
        requiresCalculation: false,
        difficulty: 1,
        estimatedSeconds: 50,
      }),
    ];
    const pack = makePack({
      questions,
      targetSessionSeconds: 100,
      timeBudgetSlackFactor: 1.0,
    });

    const logs: QuestionLog[] = [
      {
        packId: 'test_pack',
        questionId: 'calc_seen_ok',
        topicId: 'topic_1',
        sessionNumber: 1,
        sessionMode: 'daily',
        wasCorrect: true,
        timestamp: 100,
      },
      {
        packId: 'test_pack',
        questionId: 'calc_err',
        topicId: 'topic_1',
        sessionNumber: 1,
        sessionMode: 'daily',
        wasCorrect: false,
        timestamp: 200,
      },
      {
        packId: 'test_pack',
        questionId: 'concept_err',
        topicId: 'topic_1',
        sessionNumber: 1,
        sessionMode: 'daily',
        wasCorrect: false,
        timestamp: 300,
      },
    ];

    const res = selectSessionBatch(pack, logs, makeStats({ sessionNumber: 1 }), 'calculation_only', true);
    // Budget allows 2 questions: calc_err (W_e > 0) then calc_unseen -> sorted diff ASC
    expect(res.questions.map((q) => q.id)).toEqual(['calc_unseen', 'calc_err']);
  });
});

describe('session state machine (FIFO, fixed slots, retry shuffle, primer rule)', () => {
  it('enforces FIFO re-enqueue, immutable slot order, active pointer return, and retry shuffling', () => {
    const q1 = makeQuestion('q1', { difficulty: 1, topicId: 'topic_seen' });
    const q2 = makeQuestion('q2', { difficulty: 2, topicId: 'topic_seen' });
    const pack = makePack({ questions: [q1, q2] });
    const seen = new Set<string>(['topic_seen']);

    let state = startSessionState(pack, [q1, q2], 'daily', 'normal', false, seen);
    expect(state.state).toBe('answering');
    expect(state.slots).toEqual([
      { questionId: 'q1', difficulty: 1, status: 'unseen' },
      { questionId: 'q2', difficulty: 2, status: 'unseen' },
    ]);
    expect(state.queue.map((q) => q.id)).toEqual(['q1', 'q2']);
    expect(state.displayedOptionIds).toEqual(['a', 'b', 'c', 'd']);

    // Answer q1 wrong -> slot[0] becomes missed, q1 moves to tail of queue, feedback_wrong
    const wrongSubmit = submitAnswerState(state, 'b');
    expect(wrongSubmit.wasCorrect).toBe(false);
    state = wrongSubmit.nextState;
    expect(state.state).toBe('feedback_wrong');
    expect(state.selectedOptionId).toBe('b');
    expect(state.slots.map((s) => s.questionId)).toEqual(['q1', 'q2']);
    expect(state.slots[0]?.status).toBe('missed');
    expect(state.queue.map((q) => q.id)).toEqual(['q2', 'q1']);

    // Acknowledge -> moves to q2 (unseen -> clean original option order)
    const ack1 = acknowledgeFeedbackState(state, pack, seen, () => 0.999);
    expect(ack1.shouldCommitFinish).toBe(false);
    state = ack1.nextState;
    expect(state.state).toBe('answering');
    expect(state.queue[0]?.id).toBe('q2');
    expect(state.displayedOptionIds).toEqual(['a', 'b', 'c', 'd']);

    // Answer q2 correctly -> slot[1] becomes mastered, queue becomes [q1]
    const rightQ2 = submitAnswerState(state, 'a');
    expect(rightQ2.wasCorrect).toBe(true);
    state = rightQ2.nextState;
    expect(state.state).toBe('feedback_correct');
    expect(state.slots[1]?.status).toBe('mastered');
    expect(state.queue.map((q) => q.id)).toEqual(['q1']);

    // Acknowledge -> pointer returns to missed q1 slot; options MUST be shuffled even with constant rng!
    const ack2 = acknowledgeFeedbackState(state, pack, seen, () => 0.999);
    expect(ack2.shouldCommitFinish).toBe(false);
    state = ack2.nextState;
    expect(state.state).toBe('answering');
    expect(state.selectedOptionId).toBeNull();
    expect(state.queue[0]?.id).toBe('q1');
    expect(state.slots[0]?.status).toBe('missed');
    expect(state.displayedOptionIds).not.toEqual(['a', 'b', 'c', 'd']);
    expect([...state.displayedOptionIds].sort()).toEqual(['a', 'b', 'c', 'd']);

    // Formula drawer toggle does not affect slots/queue
    state = setFormulaDrawerOpen(state, true);
    expect(state.isFormulaDrawerOpen).toBe(true);
    state = setFormulaDrawerOpen(state, false);
    expect(state.isFormulaDrawerOpen).toBe(false);

    // Answer q1 correctly -> slot[0] becomes mastered, queue empty
    const rightQ1 = submitAnswerState(state, 'a');
    expect(rightQ1.wasCorrect).toBe(true);
    state = rightQ1.nextState;
    expect(state.slots).toEqual([
      { questionId: 'q1', difficulty: 1, status: 'mastered' },
      { questionId: 'q2', difficulty: 2, status: 'mastered' },
    ]);
    expect(state.queue).toHaveLength(0);

    // Acknowledge -> shouldCommitFinish = true; markFinishedState is idempotent
    const ackEnd = acknowledgeFeedbackState(state, pack, seen);
    expect(ackEnd.shouldCommitFinish).toBe(true);

    const quote1: Quote = { id: 'q1', order: 1, placement: 'end_session', text: 'Done!' };
    const quote2: Quote = { id: 'q2', order: 2, placement: 'end_session', text: 'Other!' };
    state = markFinishedState(state, quote1);
    const afterSecondMark = markFinishedState(state, quote2);
    expect(afterSecondMark.completedQuote).toEqual(quote1);
  });

  it('guarantees shuffleOptionIds changes order whenever length >= 2 and elements differ', () => {
    expect(shuffleOptionIds(['a'])).toEqual(['a']);
    expect(shuffleOptionIds(['a', 'b'], () => 0.99)).toEqual(['b', 'a']);
    expect(shuffleOptionIds(['a', 'b', 'c', 'd'], () => 0.99)).not.toEqual([
      'a',
      'b',
      'c',
      'd',
    ]);
  });

  it('triggers TopicPrimer strictly on first contact and never repeats in the same session', () => {
    const q1 = makeQuestion('q1', { topicId: 'new_topic', difficulty: 1 });
    const q2 = makeQuestion('q2', { topicId: 'new_topic', difficulty: 2 });
    const q3 = makeQuestion('q3', { topicId: 'seen_topic', difficulty: 3 });
    const pack = makePack({
      questions: [q1, q2, q3],
      primers: {
        new_topic: makePrimer('new_topic'),
        seen_topic: makePrimer('seen_topic'),
      },
    });
    const seen = new Set<string>(['seen_topic']);

    expect(shouldShowPrimer(q1, pack, seen, [])).toBe(true);
    expect(shouldShowPrimer(q3, pack, seen, [])).toBe(false);
    expect(shouldShowPrimer(q2, pack, seen, ['new_topic'])).toBe(false);

    let state = startSessionState(pack, [q1, q2, q3], 'daily', 'normal', false, seen);
    expect(state.state).toBe('primer');
    expect(state.activePrimer?.topicId).toBe('new_topic');
    expect(state.shownPrimerTopicIds).toEqual(['new_topic']);

    state = confirmPrimerState(state);
    expect(state.state).toBe('answering');
    expect(state.activePrimer).toBeNull();

    state = submitAnswerState(state, 'a').nextState;
    state = acknowledgeFeedbackState(state, pack, seen).nextState;
    // q2 shares new_topic -> skips primer
    expect(state.state).toBe('answering');
    expect(state.queue[0]?.id).toBe('q2');

    state = submitAnswerState(state, 'a').nextState;
    state = acknowledgeFeedbackState(state, pack, seen).nextState;
    // q3 has seen_topic -> skips primer
    expect(state.state).toBe('answering');
    expect(state.queue[0]?.id).toBe('q3');
  });
});

describe('SessionController + Dexie atomic commit idempotency', () => {
  const createdDbs: TestEngineDB[] = [];

  afterEach(async () => {
    for (const db of createdDbs) {
      db.close();
      await Dexie.delete(db.name);
    }
    createdDbs.length = 0;
  });

  it('commits daily session atomically once even under concurrent/repeated acknowledgeFeedback calls', async () => {
    const db = new TestEngineDB(`test-engine-${Date.now()}-${Math.random()}`);
    createdDbs.push(db);
    const { adapter, commitCalls } = createDexieAdapter(db);

    const fixedDate = new Date(2026, 11, 7, 9, 30, 0); // 2026-12-07
    const pack = makePack({
      questions: [makeQuestion('q1', { difficulty: 1 })],
      quotes: [
        { id: 'end1', order: 1, placement: 'end_session', text: 'First End' },
        { id: 'end2', order: 2, placement: 'end_session', text: 'Second End' },
      ],
    });

    const controller = new SessionController(adapter, {
      now: () => fixedDate,
      rng: () => 0.5,
    });
    const listener = vi.fn();
    controller.subscribe(listener);

    await controller.startSession(pack, 'daily', false);
    expect(controller.getState().state).toBe('answering');

    // Wrong first, then retry correctly
    await controller.submitAnswer('b');
    expect(controller.getState().state).toBe('feedback_wrong');
    await controller.acknowledgeFeedback();
    expect(controller.getState().state).toBe('answering');

    await controller.submitAnswer('a');
    expect(controller.getState().state).toBe('feedback_correct');

    // Concurrent double acknowledge on last question + sequential third call
    const [s1, s2] = await Promise.all([
      controller.acknowledgeFeedback(),
      controller.acknowledgeFeedback(),
    ]);
    const s3 = await controller.acknowledgeFeedback();

    expect(s1.state).toBe('finished');
    expect(s2.state).toBe('finished');
    expect(s3.state).toBe('finished');
    expect(s1.completedQuote?.text).toBe('First End');
    expect(s2.completedQuote?.text).toBe('First End');
    expect(s3.completedQuote?.text).toBe('First End');

    // Atomic commit executed strictly once
    expect(commitCalls()).toBe(1);

    const persistedStats = await db.userStats.get('test_pack');
    expect(persistedStats).toEqual({
      packId: 'test_pack',
      sessionNumber: 1,
      currentStreak: 1,
      longestStreak: 1,
      lastCompletedDate: '2026-12-07',
      homeQuoteIndex: 1,
      endQuoteIndex: 1,
    });

    const persistedLogs = await db.logs.where('packId').equals('test_pack').toArray();
    expect(persistedLogs).toHaveLength(2);
    expect(persistedLogs.map((l) => l.wasCorrect)).toEqual([false, true]);
    expect(persistedLogs.every((l) => l.sessionNumber === 1)).toBe(true);
    expect(listener).toHaveBeenCalled();
  });

  it('does not increment sessionNumber in calculation_only mode while updating streak and quotes', async () => {
    const db = new TestEngineDB(`test-calc-${Date.now()}-${Math.random()}`);
    createdDbs.push(db);
    const { adapter } = createDexieAdapter(db);

    await db.userStats.put(
      makeStats({
        sessionNumber: 4,
        currentStreak: 2,
        longestStreak: 2,
        lastCompletedDate: '2026-12-06',
        homeQuoteIndex: 2,
        endQuoteIndex: 1,
      }),
    );

    const pack = makePack({
      questions: [
        makeQuestion('q_calc', { requiresCalculation: true, difficulty: 1 }),
      ],
      quotes: [
        { id: 'end1', order: 1, placement: 'end_session', text: 'First End' },
        { id: 'end2', order: 2, placement: 'end_session', text: 'Second End' },
      ],
    });

    const controller = new SessionController(adapter, {
      now: () => new Date(2026, 11, 7, 10, 0, 0),
    });

    await controller.startSession(pack, 'calculation_only', true);
    await controller.submitAnswer('a');
    const finished = await controller.acknowledgeFeedback();

    expect(finished.state).toBe('finished');
    expect(finished.completedQuote?.text).toBe('Second End');

    const persistedStats = await db.userStats.get('test_pack');
    expect(persistedStats).toEqual({
      packId: 'test_pack',
      sessionNumber: 4, // unchanged in calculation_only
      currentStreak: 3,
      longestStreak: 3,
      lastCompletedDate: '2026-12-07',
      homeQuoteIndex: 3,
      endQuoteIndex: 0, // wrapped around from index 1 of 2
    });
  });
});

describe('curriculum sequencing and prerequisites (DAG)', () => {
  function makeCurriculumPack(
    focusSingleTopic = false,
    unlockThreshold = 0.75,
  ): DomainPack {
    const base = makePack({
      targetSessionSeconds: 600,
      timeBudgetSlackFactor: 1,
      primers: {
        fracoes: makePrimer('fracoes'),
        citologia: makePrimer('citologia'),
        equacoes: makePrimer('equacoes'),
        metabolismo: makePrimer('metabolismo'),
      },
      questions: [
        // Deliberately placed out-of-order in questions[] to verify engine respects curriculum order
        makeQuestion('met_1', { topicId: 'metabolismo', difficulty: 1, estimatedSeconds: 60 }),
        makeQuestion('met_2', { topicId: 'metabolismo', difficulty: 2, estimatedSeconds: 60 }),
        makeQuestion('eq_1', { topicId: 'equacoes', difficulty: 1, estimatedSeconds: 60, requiresCalculation: true }),
        makeQuestion('eq_2', { topicId: 'equacoes', difficulty: 2, estimatedSeconds: 60, requiresCalculation: true }),
        makeQuestion('cit_2', { topicId: 'citologia', difficulty: 2, estimatedSeconds: 60 }),
        makeQuestion('cit_1', { topicId: 'citologia', difficulty: 1, estimatedSeconds: 60 }),
        makeQuestion('frac_3', { topicId: 'fracoes', difficulty: 3, estimatedSeconds: 60 }),
        makeQuestion('frac_1', { topicId: 'fracoes', difficulty: 1, estimatedSeconds: 60 }),
        makeQuestion('frac_2', { topicId: 'fracoes', difficulty: 2, estimatedSeconds: 60, requiresCalculation: true }),
        makeQuestion('frac_4', { topicId: 'fracoes', difficulty: 2, estimatedSeconds: 60 }),
      ],
    });

    base.config.curriculum = {
      unlockThreshold,
      focusSingleTopic,
      topics: [
        { topicId: 'fracoes', order: 1, stage: 'Fase 1', prerequisites: [] },
        { topicId: 'citologia', order: 2, stage: 'Fase 1', prerequisites: [] },
        { topicId: 'equacoes', order: 3, stage: 'Fase 2', prerequisites: ['fracoes'] },
        { topicId: 'metabolismo', order: 4, stage: 'Fase 2', prerequisites: ['citologia'] },
      ],
    };

    return base;
  }

  it('blocks dependent topics until prerequisite meets threshold and orders topicOrder ASC -> difficulty ASC', () => {
    const pack = makeCurriculumPack(false, 0.75);

    // Conceptual pool (`includeCalculations: false`):
    // fracoes has 3 conceptual questions (frac_1, frac_3, frac_4)
    // citologia has 2 conceptual questions (cit_1, cit_2)
    // metabolismo has 2 conceptual questions (locked by citologia)
    const session1 = selectSessionBatch(pack, [], makeStats(), 'daily', false);
    expect(session1.questions.map((q) => q.id)).toEqual([
      'frac_1',
      'frac_4',
      'frac_3',
      'cit_1',
      'cit_2',
    ]);

    // Getting only 1 of 2 citologia questions right (< Math.ceil(2 * 0.75) = 2) keeps metabolismo locked
    const partialLogs: QuestionLog[] = [
      {
        id: 1,
        packId: 'test_pack',
        questionId: 'cit_1',
        topicId: 'citologia',
        sessionNumber: 1,
        sessionMode: 'daily',
        wasCorrect: true,
        timestamp: 1000,
      },
    ];
    const pool = filterPoolByMode(pack.questions, 'daily', false);
    const statusBeforeUnlock = getCurriculumStatus(pack, partialLogs, pool);
    expect(statusBeforeUnlock.find((s) => s.topicId === 'citologia')?.status).toBe('in_progress');
    expect(statusBeforeUnlock.find((s) => s.topicId === 'metabolismo')).toMatchObject({
      status: 'locked',
      missingPrerequisites: ['citologia'],
    });

    const sessionPartial = selectSessionBatch(pack, partialLogs, makeStats({ sessionNumber: 1 }), 'daily', false);
    expect(sessionPartial.questions.some((q) => q.topicId === 'metabolismo')).toBe(false);
    // Prioritizes remaining unseen fracoes + cit_2 before already-mastered cit_1
    expect(sessionPartial.questions.map((q) => q.id)).toEqual([
      'frac_1',
      'frac_4',
      'frac_3',
      'cit_2',
      'cit_1',
    ]);

    // Mastering cit_2 unlocks metabolismo on the next session!
    const unlockedLogs: QuestionLog[] = [
      ...partialLogs,
      {
        id: 2,
        packId: 'test_pack',
        questionId: 'cit_2',
        topicId: 'citologia',
        sessionNumber: 2,
        sessionMode: 'daily',
        wasCorrect: true,
        timestamp: 2000,
      },
    ];
    const statusAfterUnlock = getCurriculumStatus(pack, unlockedLogs, pool);
    expect(statusAfterUnlock.find((s) => s.topicId === 'citologia')?.status).toBe('completed');
    expect(statusAfterUnlock.find((s) => s.topicId === 'metabolismo')?.status).toBe('in_progress');

    const sessionUnlocked = selectSessionBatch(pack, unlockedLogs, makeStats({ sessionNumber: 2 }), 'daily', false);
    expect(sessionUnlocked.questions.map((q) => q.topicId)).toContain('metabolismo');
    // Unseen fracoes (order 1) and metabolismo (order 4) come first, followed by recycled citologia
    expect(sessionUnlocked.questions.map((q) => q.id)).toEqual([
      'frac_1',
      'frac_4',
      'frac_3',
      'met_1',
      'met_2',
      'cit_1',
      'cit_2',
    ]);
  });

  it('prevents deadlock in calculation_only when a prerequisite topic has zero calculation questions', () => {
    const pack = makeCurriculumPack(false, 0.75);
    // Add dependency from equacoes -> citologia (citologia has 0 calculation questions)
    const eqNode = pack.config.curriculum!.topics.find((t) => t.topicId === 'equacoes')!;
    eqNode.prerequisites = ['fracoes', 'citologia'];

    // In calculation_only, fracoes has 1 calc question (frac_2), equacoes has 2 (eq_1, eq_2), citologia has 0
    const calcPool = filterPoolByMode(pack.questions, 'calculation_only', true);
    const initialStatus = getCurriculumStatus(pack, [], calcPool);
    expect(initialStatus.find((s) => s.topicId === 'citologia')).toMatchObject({
      status: 'completed',
      hasQuestionsInPool: false,
    });
    expect(initialStatus.find((s) => s.topicId === 'equacoes')).toMatchObject({
      status: 'locked',
      missingPrerequisites: ['fracoes'],
    });

    // Session 1 calculation_only selects only frac_2
    const calcSession1 = selectSessionBatch(pack, [], makeStats(), 'calculation_only', true);
    expect(calcSession1.questions.map((q) => q.id)).toEqual(['frac_2']);

    // Completing frac_2 immediately unlocks equacoes even though citologia had 0 calc logs!
    const logsAfterFrac: QuestionLog[] = [
      {
        id: 1,
        packId: 'test_pack',
        questionId: 'frac_2',
        topicId: 'fracoes',
        sessionNumber: 1,
        sessionMode: 'calculation_only',
        wasCorrect: true,
        timestamp: 1000,
      },
    ];
    const calcSession2 = selectSessionBatch(pack, logsAfterFrac, makeStats(), 'calculation_only', true);
    // Unlocked equacoes questions appear before recycled frac_2
    expect(calcSession2.questions.map((q) => q.id)).toEqual(['eq_1', 'eq_2', 'frac_2']);
  });

  it('restricts unseen items to a single active topic when focusSingleTopic is true', () => {
    const pack = makeCurriculumPack(true, 0.75);
    const session = selectSessionBatch(pack, [], makeStats(), 'daily', false);

    // Only fracoes (first unlocked in_progress topic) is packed when focusSingleTopic is true
    expect(session.questions.map((q) => q.id)).toEqual(['frac_1', 'frac_4', 'frac_3']);
  });

  it('keeps legacy difficulty-ASC behavior unchanged when curriculum is absent', () => {
    const legacy = makePack({
      targetSessionSeconds: 600,
      timeBudgetSlackFactor: 1,
      questions: [
        makeQuestion('q_t2_d1', { topicId: 't2', difficulty: 1, estimatedSeconds: 60 }),
        makeQuestion('q_t1_d3', { topicId: 't1', difficulty: 3, estimatedSeconds: 60 }),
        makeQuestion('q_t1_d1', { topicId: 't1', difficulty: 1, estimatedSeconds: 60 }),
      ],
    });
    const session = selectSessionBatch(legacy, [], makeStats(), 'daily', false);
    expect(session.questions.map((q) => q.id)).toEqual(['q_t2_d1', 'q_t1_d1', 'q_t1_d3']);
  });
});
