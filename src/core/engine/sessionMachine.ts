import type {
  DomainPack,
  ProgressSlot,
  Question,
  Quote,
  SessionMode,
  SessionRuntimeState,
  SessionType,
  SlotStatus,
} from '../../../orchestrator/CONTRACTS.ts';

/**
 * Creates the initial idle session runtime state.
 */
export function createIdleSessionState(
  packId: string,
  includeCalculations: boolean,
): SessionRuntimeState {
  return {
    packId,
    mode: 'daily',
    sessionType: 'normal',
    includeCalculations,
    state: 'idle',
    slots: [],
    queue: [],
    activePrimer: null,
    shownPrimerTopicIds: [],
    selectedOptionId: null,
    displayedOptionIds: [],
    isFormulaDrawerOpen: false,
    completedQuote: null,
  };
}

function isSameOrder(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) {
    return false;
  }
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) {
      return false;
    }
  }
  return true;
}

/**
 * Shuffles option IDs using Fisher-Yates. When `optionIds.length >= 2` and
 * at least two distinct IDs exist, guarantees the returned order differs from
 * the original order.
 */
export function shuffleOptionIds(
  optionIds: string[],
  rng: () => number = Math.random,
): string[] {
  const result = [...optionIds];
  if (result.length < 2) {
    return result;
  }

  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const atI = result[i];
    const atJ = result[j];
    if (atI !== undefined && atJ !== undefined) {
      result[i] = atJ;
      result[j] = atI;
    }
  }

  if (isSameOrder(result, optionIds)) {
    const first = result[0];
    const swapIdx = result.findIndex((id, idx) => idx > 0 && id !== first);
    if (first !== undefined && swapIdx > 0) {
      const target = result[swapIdx];
      if (target !== undefined) {
        result[0] = target;
        result[swapIdx] = first;
      }
    }
  }

  return result;
}

/**
 * Evaluates the 3 first-contact conditions for showing a TopicPrimer before `question`.
 */
export function shouldShowPrimer(
  question: Question,
  pack: DomainPack,
  seenTopicIds: ReadonlySet<string>,
  shownPrimerTopicIds: readonly string[],
): boolean {
  if (pack.primers[question.topicId] === undefined) {
    return false;
  }
  if (seenTopicIds.has(question.topicId)) {
    return false;
  }
  if (shownPrimerTopicIds.includes(question.topicId)) {
    return false;
  }
  return true;
}

/**
 * Initializes the session runtime state with fixed progress slots and the FIFO queue.
 */
export function startSessionState(
  pack: DomainPack,
  questions: Question[],
  mode: SessionMode,
  sessionType: SessionType,
  includeCalculations: boolean,
  seenTopicIds: ReadonlySet<string>,
): SessionRuntimeState {
  const firstQuestion = questions[0];
  if (firstQuestion === undefined) {
    return {
      ...createIdleSessionState(pack.config.packId, includeCalculations),
      mode,
      sessionType,
    };
  }

  const slots: ProgressSlot[] = questions.map((question) => ({
    questionId: question.id,
    difficulty: question.difficulty,
    status: 'unseen',
  }));

  const showPrimer = shouldShowPrimer(firstQuestion, pack, seenTopicIds, []);
  const primer = showPrimer ? (pack.primers[firstQuestion.topicId] ?? null) : null;

  return {
    packId: pack.config.packId,
    mode,
    sessionType,
    includeCalculations,
    state: primer !== null ? 'primer' : 'answering',
    slots,
    queue: [...questions],
    activePrimer: primer,
    shownPrimerTopicIds: primer !== null ? [firstQuestion.topicId] : [],
    selectedOptionId: null,
    displayedOptionIds: firstQuestion.options.map((option) => option.id),
    isFormulaDrawerOpen: false,
    completedQuote: null,
  };
}

/**
 * Confirms reading of the active TopicPrimer and transitions to `'answering'`.
 */
export function confirmPrimerState(runtime: SessionRuntimeState): SessionRuntimeState {
  if (runtime.state !== 'primer') {
    return runtime;
  }

  return {
    ...runtime,
    state: 'answering',
    activePrimer: null,
  };
}

/**
 * Submits an answer for `queue[0]`, updating its fixed slot status and advancing
 * or re-enqueueing in the FIFO queue without leaking the correct option on wrong answers.
 */
export function submitAnswerState(
  runtime: SessionRuntimeState,
  optionId: string,
): {
  nextState: SessionRuntimeState;
  wasCorrect: boolean;
  answeredQuestion: Question;
} {
  if (runtime.state !== 'answering') {
    throw new Error(`Cannot submit answer while session is in state "${runtime.state}".`);
  }

  const currentQuestion = runtime.queue[0];
  if (currentQuestion === undefined) {
    throw new Error('Cannot submit answer when the question queue is empty.');
  }

  const optionExists = currentQuestion.options.some((option) => option.id === optionId);
  if (!optionExists) {
    throw new Error(
      `Option "${optionId}" does not exist on question "${currentQuestion.id}".`,
    );
  }

  const wasCorrect = optionId === currentQuestion.correctOptionId;
  const nextSlotStatus: SlotStatus = wasCorrect ? 'mastered' : 'missed';

  const nextSlots = runtime.slots.map((slot) =>
    slot.questionId === currentQuestion.id ? { ...slot, status: nextSlotStatus } : slot,
  );

  const restQueue = runtime.queue.slice(1);
  const nextQueue = wasCorrect ? restQueue : [...restQueue, currentQuestion];

  return {
    nextState: {
      ...runtime,
      state: wasCorrect ? 'feedback_correct' : 'feedback_wrong',
      slots: nextSlots,
      queue: nextQueue,
      selectedOptionId: optionId,
      isFormulaDrawerOpen: false,
    },
    wasCorrect,
    answeredQuestion: currentQuestion,
  };
}

/**
 * Advances from feedback state to the next question (primer or answering),
 * shuffling options when the next question is a retry (`status === 'missed'`),
 * or signals that the session queue is empty and ready to commit.
 */
export function acknowledgeFeedbackState(
  runtime: SessionRuntimeState,
  pack: DomainPack,
  seenTopicIds: ReadonlySet<string>,
  rng: () => number = Math.random,
): { nextState: SessionRuntimeState; shouldCommitFinish: boolean } {
  if (runtime.state !== 'feedback_correct' && runtime.state !== 'feedback_wrong') {
    return { nextState: runtime, shouldCommitFinish: false };
  }

  const nextQuestion = runtime.queue[0];
  if (nextQuestion === undefined) {
    return { nextState: runtime, shouldCommitFinish: true };
  }

  const slot = runtime.slots.find((item) => item.questionId === nextQuestion.id);
  const rawOptionIds = nextQuestion.options.map((option) => option.id);
  const displayedOptionIds =
    slot?.status === 'missed' ? shuffleOptionIds(rawOptionIds, rng) : rawOptionIds;

  const showPrimer = shouldShowPrimer(
    nextQuestion,
    pack,
    seenTopicIds,
    runtime.shownPrimerTopicIds,
  );
  const primer = showPrimer ? (pack.primers[nextQuestion.topicId] ?? null) : null;

  return {
    nextState: {
      ...runtime,
      state: primer !== null ? 'primer' : 'answering',
      activePrimer: primer,
      shownPrimerTopicIds:
        primer !== null
          ? [...runtime.shownPrimerTopicIds, nextQuestion.topicId]
          : runtime.shownPrimerTopicIds,
      selectedOptionId: null,
      displayedOptionIds,
      isFormulaDrawerOpen: false,
    },
    shouldCommitFinish: false,
  };
}

/**
 * Idempotently transitions the session state to `'finished'` with the locked completion quote.
 */
export function markFinishedState(
  runtime: SessionRuntimeState,
  completedQuote: Quote,
): SessionRuntimeState {
  if (runtime.state === 'finished' && runtime.completedQuote !== null) {
    return runtime;
  }

  return {
    ...runtime,
    state: 'finished',
    activePrimer: null,
    selectedOptionId: null,
    displayedOptionIds: [],
    isFormulaDrawerOpen: false,
    completedQuote,
  };
}

/**
 * Toggles the formula drawer visibility without resetting question progress.
 */
export function setFormulaDrawerOpen(
  runtime: SessionRuntimeState,
  isOpen: boolean,
): SessionRuntimeState {
  if (runtime.isFormulaDrawerOpen === isOpen) {
    return runtime;
  }

  return {
    ...runtime,
    isFormulaDrawerOpen: isOpen,
  };
}
