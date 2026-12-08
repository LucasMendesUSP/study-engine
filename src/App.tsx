import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { embeddedPacks } from 'virtual:embedded-packs';
import type {
  DomainPack,
  Question,
  QuestionLog,
  SessionMode,
  SessionRuntimeState,
  UserPreferences,
  UserStats,
} from '../orchestrator/CONTRACTS';
import {
  commitSessionCompletionAtomic,
  getActivePackId,
  getOrInitUserPreferences,
  getOrInitUserStats,
  getPackLogs,
  getSeenTopicIds,
  listAvailablePacks,
  loadPackById,
  recordQuestionLog,
  setActivePackId,
  updateIncludeCalculations,
} from './core/db';
import {
  SessionController,
  type SessionPersistenceAdapter,
} from './core/engine';
import { ThemeProvider } from './core/theme';
import { ExerciseView } from './features/exercise/ExerciseView';
import { HomeView } from './features/home/HomeView';
import { PackManagerModal } from './features/packs/PackManagerModal';
import { TopicPrimerView } from './features/primer/TopicPrimerView';
import { SessionSummaryView } from './features/summary/SessionSummaryView';

interface LoadedPackData {
  pack: DomainPack;
  stats: UserStats;
  preferences: UserPreferences;
  logs: QuestionLog[];
}

function createPersistenceAdapter(): SessionPersistenceAdapter {
  return {
    getOrInitUserStats: (packId) => getOrInitUserStats(packId),
    getPackLogs: (packId) => getPackLogs(packId),
    getSeenTopicIds: (packId) => getSeenTopicIds(packId),
    recordQuestionLog: (entry) => recordQuestionLog(entry),
    commitSessionCompletionAtomic: (input) =>
      commitSessionCompletionAtomic(input),
  };
}

async function resolveInitialPackId(): Promise<string> {
  const storedId = await getActivePackId();
  if (storedId) {
    return storedId;
  }

  const firstEmbedded = embeddedPacks[0]?.packId;
  if (firstEmbedded) {
    return firstEmbedded;
  }

  const available = await listAvailablePacks(embeddedPacks);
  const firstAvailable = available[0]?.packId;
  if (firstAvailable) {
    return firstAvailable;
  }

  throw new Error('Nenhum pacote de estudo disponível.');
}

async function fetchPackBundle(packId: string): Promise<LoadedPackData> {
  const pack = await loadPackById(packId, embeddedPacks);
  const [stats, preferences, logs] = await Promise.all([
    getOrInitUserStats(pack.config.packId),
    getOrInitUserPreferences(
      pack.config.packId,
      pack.config.homeAppearance.defaultIncludeCalculations,
    ),
    getPackLogs(pack.config.packId),
  ]);

  return { pack, stats, preferences, logs };
}

export function App() {
  const controllerRef = useRef<SessionController | null>(null);
  if (controllerRef.current === null) {
    controllerRef.current = new SessionController(createPersistenceAdapter());
  }
  const controller = controllerRef.current;

  const [runtime, setRuntime] = useState<SessionRuntimeState>(() =>
    controller.getState(),
  );
  const [packData, setPackData] = useState<LoadedPackData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [sessionError, setSessionError] = useState<string | null>(null);
  const [isLoadingPack, setIsLoadingPack] = useState(true);
  const [isStartingSession, setIsStartingSession] = useState(false);
  const [isSubmittingAnswer, setIsSubmittingAnswer] = useState(false);
  const [feedbackQuestion, setFeedbackQuestion] = useState<Question | null>(
    null,
  );
  const [isPackModalOpen, setIsPackModalOpen] = useState(false);

  useEffect(() => {
    return controller.subscribe((nextState) => {
      setRuntime(nextState);
    });
  }, [controller]);

  const loadAndActivatePack = useCallback(
    async (targetPackId?: string) => {
      setIsLoadingPack(true);
      setLoadError(null);
      setSessionError(null);

      try {
        const candidateId = targetPackId ?? (await resolveInitialPackId());
        let bundle: LoadedPackData;

        try {
          bundle = await fetchPackBundle(candidateId);
        } catch (primaryErr) {
          const fallbackId = embeddedPacks[0]?.packId;
          if (!targetPackId && fallbackId && fallbackId !== candidateId) {
            bundle = await fetchPackBundle(fallbackId);
          } else {
            throw primaryErr;
          }
        }

        await setActivePackId(bundle.pack.config.packId);
        controller.resetToIdle(
          bundle.pack.config.packId,
          bundle.preferences.includeCalculations,
        );
        setFeedbackQuestion(null);
        setPackData(bundle);
      } catch (err) {
        setLoadError(
          err instanceof Error
            ? err.message
            : 'Erro ao carregar pacote de estudo.',
        );
      } finally {
        setIsLoadingPack(false);
      }
    },
    [controller],
  );

  useEffect(() => {
    void loadAndActivatePack();
  }, [loadAndActivatePack]);

  const refreshActivePackStatsAndLogs = useCallback(async (packId: string) => {
    const [stats, logs] = await Promise.all([
      getOrInitUserStats(packId),
      getPackLogs(packId),
    ]);
    setPackData((prev) => {
      if (!prev || prev.pack.config.packId !== packId) {
        return prev;
      }
      return {
        ...prev,
        stats,
        logs,
      };
    });
  }, []);

  const handleToggleIncludeCalculations = useCallback(
    async (nextValue: boolean) => {
      if (!packData) {
        return;
      }
      const packId = packData.pack.config.packId;
      const updated = await updateIncludeCalculations(packId, nextValue);
      setPackData((prev) =>
        prev && prev.pack.config.packId === packId
          ? { ...prev, preferences: updated }
          : prev,
      );
    },
    [packData],
  );

  const handleStartSession = useCallback(
    async (mode: SessionMode, includeCalculations: boolean) => {
      if (!packData) {
        return;
      }
      setIsStartingSession(true);
      setSessionError(null);
      setFeedbackQuestion(null);

      try {
        const nextState = await controller.startSession(
          packData.pack,
          mode,
          includeCalculations,
        );
        if (nextState.state === 'idle') {
          setSessionError(
            'Nenhuma questão disponível para este modo neste pacote.',
          );
        }
      } catch (err) {
        setSessionError(
          err instanceof Error ? err.message : 'Erro ao iniciar sessão.',
        );
      } finally {
        setIsStartingSession(false);
      }
    },
    [controller, packData],
  );

  const handleConfirmPrimer = useCallback(() => {
    controller.confirmPrimer();
  }, [controller]);

  const handleSelectOption = useCallback(
    async (optionId: string) => {
      if (isSubmittingAnswer) {
        return;
      }
      const currentQuestion = controller.getState().queue[0] ?? null;
      if (!currentQuestion) {
        return;
      }

      setFeedbackQuestion(currentQuestion);
      setIsSubmittingAnswer(true);
      setSessionError(null);

      try {
        await controller.submitAnswer(optionId);
      } catch (err) {
        setFeedbackQuestion(null);
        setSessionError(
          err instanceof Error ? err.message : 'Erro ao registrar resposta.',
        );
      } finally {
        setIsSubmittingAnswer(false);
      }
    },
    [controller, isSubmittingAnswer],
  );

  const handleAcknowledgeFeedback = useCallback(async () => {
    if (!packData) {
      return;
    }

    try {
      const nextState = await controller.acknowledgeFeedback();
      setFeedbackQuestion(null);
      if (nextState.state === 'finished') {
        await refreshActivePackStatsAndLogs(packData.pack.config.packId);
      }
    } catch (err) {
      setSessionError(
        err instanceof Error ? err.message : 'Erro ao avançar na sessão.',
      );
    }
  }, [controller, packData, refreshActivePackStatsAndLogs]);

  const handleSetFormulaDrawerOpen = useCallback(
    (isOpen: boolean) => {
      controller.setFormulaDrawerOpen(isOpen);
    },
    [controller],
  );

  const handleReturnHome = useCallback(async () => {
    if (!packData) {
      return;
    }
    const packId = packData.pack.config.packId;
    controller.resetToIdle(packId, packData.preferences.includeCalculations);
    setFeedbackQuestion(null);
    setSessionError(null);
    await refreshActivePackStatsAndLogs(packId);
  }, [controller, packData, refreshActivePackStatsAndLogs]);

  const activeExerciseQuestion = useMemo<Question | null>(() => {
    if (runtime.state === 'answering') {
      return runtime.queue[0] ?? null;
    }
    if (
      runtime.state === 'feedback_correct' ||
      runtime.state === 'feedback_wrong'
    ) {
      return feedbackQuestion ?? runtime.queue[0] ?? null;
    }
    return null;
  }, [feedbackQuestion, runtime.queue, runtime.state]);

  const activeSubjectId = useMemo<string | null>(() => {
    if (runtime.state === 'primer') {
      return runtime.activePrimer?.subjectId ?? null;
    }
    if (
      runtime.state === 'answering' ||
      runtime.state === 'feedback_correct' ||
      runtime.state === 'feedback_wrong'
    ) {
      return activeExerciseQuestion?.subjectId ?? null;
    }
    return null;
  }, [activeExerciseQuestion, runtime.activePrimer, runtime.state]);

  if (isLoadingPack && !packData) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-slate-50 px-6 text-slate-900">
        <div className="text-center">
          <div className="mx-auto mb-3 h-8 w-8 animate-spin rounded-full border-4 border-slate-300 border-t-slate-900" />
          <p className="text-sm font-semibold text-slate-700">
            Carregando pacote de estudo...
          </p>
        </div>
      </div>
    );
  }

  if (loadError || !packData) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-slate-50 px-6 text-slate-900">
        <div className="w-full max-w-md rounded-3xl border border-red-200 bg-red-50 p-5 text-red-950">
          <h1 className="text-base font-bold">Não foi possível abrir o pacote</h1>
          <p className="mt-2 text-sm leading-relaxed">
            {loadError ?? 'Nenhum pacote encontrado.'}
          </p>
        </div>
        <div className="flex w-full max-w-md gap-3">
          <button
            type="button"
            onClick={() => {
              void loadAndActivatePack();
            }}
            className="flex min-h-[48px] flex-1 items-center justify-center rounded-2xl bg-slate-900 px-4 text-sm font-bold text-white"
          >
            Tentar novamente
          </button>
          <button
            type="button"
            onClick={() => setIsPackModalOpen(true)}
            className="flex min-h-[48px] flex-1 items-center justify-center rounded-2xl border border-slate-300 bg-white px-4 text-sm font-bold text-slate-900"
          >
            Gerenciar pacotes
          </button>
        </div>

        <PackManagerModal
          isOpen={isPackModalOpen}
          activePackId={''}
          embeddedPacks={embeddedPacks}
          onClose={() => setIsPackModalOpen(false)}
          onSelectPack={async (nextId) => {
            await loadAndActivatePack(nextId);
          }}
        />
      </div>
    );
  }

  const { pack, stats, preferences, logs } = packData;

  return (
    <ThemeProvider config={pack.config} activeSubjectId={activeSubjectId}>
      {runtime.state === 'primer' && runtime.activePrimer ? (
        <TopicPrimerView
          primer={runtime.activePrimer}
          packId={pack.config.packId}
          onConfirm={handleConfirmPrimer}
        />
      ) : (runtime.state === 'answering' ||
          runtime.state === 'feedback_correct' ||
          runtime.state === 'feedback_wrong') &&
        activeExerciseQuestion ? (
        <ExerciseView
          pack={pack}
          runtime={runtime}
          question={activeExerciseQuestion}
          isSubmitting={isSubmittingAnswer}
          onSelectOption={(optionId) => {
            void handleSelectOption(optionId);
          }}
          onAcknowledgeFeedback={() => {
            void handleAcknowledgeFeedback();
          }}
          onSetFormulaDrawerOpen={handleSetFormulaDrawerOpen}
          onExitSession={() => {
            void handleReturnHome();
          }}
        />
      ) : runtime.state === 'finished' ? (
        <SessionSummaryView
          pack={pack}
          stats={stats}
          mode={runtime.mode}
          includeCalculations={runtime.includeCalculations}
          completedQuote={runtime.completedQuote}
          isStartingSession={isStartingSession}
          onStartAnother={(mode, includeCalc) => {
            void handleStartSession(mode, includeCalc);
          }}
          onReturnHome={() => {
            void handleReturnHome();
          }}
        />
      ) : (
        <HomeView
          pack={pack}
          stats={stats}
          logs={logs}
          includeCalculations={preferences.includeCalculations}
          isStartingSession={isStartingSession}
          sessionError={sessionError}
          onToggleIncludeCalculations={(nextValue) => {
            void handleToggleIncludeCalculations(nextValue);
          }}
          onStartSession={(mode, includeCalc) => {
            void handleStartSession(mode, includeCalc);
          }}
          onOpenPackManager={() => setIsPackModalOpen(true)}
        />
      )}

      <PackManagerModal
        isOpen={isPackModalOpen}
        activePackId={pack.config.packId}
        embeddedPacks={embeddedPacks}
        onClose={() => setIsPackModalOpen(false)}
        onSelectPack={async (nextId) => {
          await loadAndActivatePack(nextId);
        }}
      />
    </ThemeProvider>
  );
}

export default App;
