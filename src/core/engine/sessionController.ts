import type {
  DomainPack,
  QuestionLog,
  Quote,
  SessionMode,
  SessionRuntimeState,
  UserStats,
} from '../../../orchestrator/CONTRACTS.ts';
import { selectCircularQuote } from './quotes';
import { selectSessionBatch } from './selection';
import {
  acknowledgeFeedbackState,
  confirmPrimerState,
  createIdleSessionState,
  markFinishedState,
  setFormulaDrawerOpen,
  startSessionState,
  submitAnswerState,
} from './sessionMachine';
import { computeUpdatedStreak, formatLocalDate } from './streak';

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

export interface SessionPersistenceAdapter {
  getOrInitUserStats(packId: string): Promise<UserStats>;
  getPackLogs(packId: string): Promise<QuestionLog[]>;
  getSeenTopicIds(packId: string): Promise<Set<string>>;
  recordQuestionLog(entry: Omit<QuestionLog, 'id'>): Promise<number>;
  commitSessionCompletionAtomic(
    input: AtomicSessionCommitInput,
  ): Promise<{ stats: UserStats; completedQuote: Quote }>;
}

export interface SessionControllerOptions {
  now?: () => Date;
  rng?: () => number;
  initialPackId?: string;
  initialIncludeCalculations?: boolean;
}

export type SessionStateListener = (state: SessionRuntimeState) => void;

/**
 * Stateful controller coordinating the pure session state machine with
 * persistence repositories and an idempotent atomic end-of-session commit.
 */
export class SessionController {
  private state: SessionRuntimeState;
  private activePack: DomainPack | null = null;
  private seenTopicIds: Set<string> = new Set();
  private activeSessionNumber = 0;
  private commitPromise: Promise<{ stats: UserStats; completedQuote: Quote }> | null = null;
  private isSubmitting = false;
  private readonly listeners: Set<SessionStateListener> = new Set();
  private readonly persistence: SessionPersistenceAdapter;
  private readonly now: () => Date;
  private readonly rng: () => number;

  constructor(
    persistence: SessionPersistenceAdapter,
    options?: SessionControllerOptions,
  ) {
    this.persistence = persistence;
    this.now = options?.now ?? (() => new Date());
    this.rng = options?.rng ?? Math.random;
    this.state = createIdleSessionState(
      options?.initialPackId ?? '',
      options?.initialIncludeCalculations ?? false,
    );
  }

  getState(): SessionRuntimeState {
    return this.state;
  }

  subscribe(listener: SessionStateListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private setState(next: SessionRuntimeState): void {
    this.state = next;
    for (const listener of this.listeners) {
      listener(this.state);
    }
  }

  async startSession(
    pack: DomainPack,
    mode: SessionMode,
    includeCalculations: boolean,
  ): Promise<SessionRuntimeState> {
    this.commitPromise = null;
    this.isSubmitting = false;
    this.activePack = pack;

    this.setState({
      ...createIdleSessionState(pack.config.packId, includeCalculations),
      mode,
      state: 'loading',
    });

    const [stats, logs, seenTopics] = await Promise.all([
      this.persistence.getOrInitUserStats(pack.config.packId),
      this.persistence.getPackLogs(pack.config.packId),
      this.persistence.getSeenTopicIds(pack.config.packId),
    ]);

    this.seenTopicIds = new Set(seenTopics);
    this.activeSessionNumber = stats.sessionNumber + 1;

    const { sessionType, questions } = selectSessionBatch(
      pack,
      logs,
      stats,
      mode,
      includeCalculations,
    );

    const next = startSessionState(
      pack,
      questions,
      mode,
      sessionType,
      includeCalculations,
      this.seenTopicIds,
    );

    this.setState(next);
    return this.state;
  }

  confirmPrimer(): SessionRuntimeState {
    const next = confirmPrimerState(this.state);
    if (next !== this.state) {
      this.setState(next);
    }
    return this.state;
  }

  async submitAnswer(
    optionId: string,
  ): Promise<{ wasCorrect: boolean; state: SessionRuntimeState }> {
    if (this.isSubmitting) {
      throw new Error('An answer submission is already in progress.');
    }

    this.isSubmitting = true;
    try {
      const { nextState, wasCorrect, answeredQuestion } = submitAnswerState(
        this.state,
        optionId,
      );

      await this.persistence.recordQuestionLog({
        packId: this.state.packId,
        questionId: answeredQuestion.id,
        topicId: answeredQuestion.topicId,
        sessionNumber: this.activeSessionNumber,
        sessionMode: this.state.mode,
        wasCorrect,
        timestamp: this.now().getTime(),
      });

      this.seenTopicIds.add(answeredQuestion.topicId);
      this.setState(nextState);
      return { wasCorrect, state: this.state };
    } finally {
      this.isSubmitting = false;
    }
  }

  async acknowledgeFeedback(): Promise<SessionRuntimeState> {
    if (this.state.state === 'finished') {
      return this.state;
    }

    if (this.activePack === null) {
      return this.state;
    }

    if (this.commitPromise !== null) {
      const { completedQuote } = await this.commitPromise;
      const finished = markFinishedState(this.state, completedQuote);
      if (finished !== this.state) {
        this.setState(finished);
      }
      return this.state;
    }

    const { nextState, shouldCommitFinish } = acknowledgeFeedbackState(
      this.state,
      this.activePack,
      this.seenTopicIds,
      this.rng,
    );

    if (!shouldCommitFinish) {
      if (nextState !== this.state) {
        this.setState(nextState);
      }
      return this.state;
    }

    const pack = this.activePack;
    const mode = this.state.mode;
    const todayLocal = formatLocalDate(this.now());

    this.commitPromise = this.persistence.commitSessionCompletionAtomic({
      packId: pack.config.packId,
      mode,
      todayLocal,
      quotes: pack.quotes,
      fallbackEndQuote: pack.config.homeAppearance.fallbackEndQuote,
      computeNextStats: (current: UserStats) => {
        const streakUpdate = computeUpdatedStreak(current, todayLocal);
        const { quote: completedQuote, nextIndex } = selectCircularQuote(
          pack.quotes,
          'end_session',
          current.endQuoteIndex,
          pack.config.homeAppearance.fallbackEndQuote,
        );

        const nextStats: UserStats = {
          ...current,
          ...streakUpdate,
          sessionNumber:
            mode === 'daily' ? current.sessionNumber + 1 : current.sessionNumber,
          endQuoteIndex: nextIndex,
          homeQuoteIndex: current.homeQuoteIndex + 1,
        };

        return {
          stats: nextStats,
          completedQuote,
        };
      },
    });

    try {
      const { completedQuote } = await this.commitPromise;
      const finished = markFinishedState(this.state, completedQuote);
      this.setState(finished);
      return this.state;
    } catch (error) {
      this.commitPromise = null;
      throw error;
    }
  }

  setFormulaDrawerOpen(isOpen: boolean): SessionRuntimeState {
    const next = setFormulaDrawerOpen(this.state, isOpen);
    if (next !== this.state) {
      this.setState(next);
    }
    return this.state;
  }

  resetToIdle(packId?: string, includeCalculations?: boolean): SessionRuntimeState {
    this.commitPromise = null;
    this.isSubmitting = false;
    this.activePack = null;
    this.seenTopicIds = new Set();
    this.activeSessionNumber = 0;

    const next = createIdleSessionState(
      packId ?? this.state.packId,
      includeCalculations ?? this.state.includeCalculations,
    );
    this.setState(next);
    return this.state;
  }
}
