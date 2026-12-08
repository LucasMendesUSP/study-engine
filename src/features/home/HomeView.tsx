import { useMemo, useState } from 'react';
import type {
  DomainPack,
  QuestionLog,
  SessionMode,
  UserStats,
} from '../../../orchestrator/CONTRACTS';
import {
  filterPoolByMode,
  formatLocalDate,
  getCurriculumStatus,
  getLast7DaysStatus,
  getReviewCountdown,
  getVisualStreak,
  selectCircularQuote,
} from '../../core/engine';
import { CurriculumModal } from './CurriculumModal';

export interface HomeViewProps {
  pack: DomainPack;
  stats: UserStats;
  logs: QuestionLog[];
  includeCalculations: boolean;
  isStartingSession: boolean;
  sessionError: string | null;
  onToggleIncludeCalculations: (nextValue: boolean) => void;
  onStartSession: (mode: SessionMode, includeCalculations: boolean) => void;
  onOpenPackManager: () => void;
}

function resolveBackgroundImageUrl(src: string, packId: string): string {
  if (
    src.startsWith('http://') ||
    src.startsWith('https://') ||
    src.startsWith('data:') ||
    src.startsWith('/')
  ) {
    return src;
  }
  const rawBase = import.meta.env.BASE_URL || '/';
  const baseUrl = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;
  const normalizedSrc = src.startsWith('./') ? src.slice(2) : src;
  return `${baseUrl}packs/${encodeURIComponent(packId)}/${normalizedSrc}`;
}

export function HomeView({
  pack,
  stats,
  logs,
  includeCalculations,
  isStartingSession,
  sessionError,
  onToggleIncludeCalculations,
  onStartSession,
  onOpenPackManager,
}: HomeViewProps) {
  const [isCurriculumOpen, setIsCurriculumOpen] = useState(false);

  const todayLocal = formatLocalDate(new Date());

  const curriculumStatuses = useMemo(() => {
    if (!pack.config.curriculum || pack.config.curriculum.topics.length === 0) {
      return [];
    }
    const pool = filterPoolByMode(
      pack.questions,
      'daily',
      includeCalculations,
    );
    return getCurriculumStatus(pack, logs, pool);
  }, [pack, logs, includeCalculations]);

  const curriculumSummary = useMemo(() => {
    let completed = 0;
    let inProgress = 0;
    let locked = 0;
    for (const item of curriculumStatuses) {
      if (item.status === 'completed') completed += 1;
      else if (item.status === 'in_progress') inProgress += 1;
      else locked += 1;
    }
    return {
      completed,
      inProgress,
      locked,
      total: curriculumStatuses.length,
    };
  }, [curriculumStatuses]);

  const visualStreak = useMemo(
    () => getVisualStreak(stats, todayLocal),
    [stats, todayLocal],
  );

  const last7Days = useMemo(
    () => getLast7DaysStatus(stats, logs, todayLocal),
    [stats, logs, todayLocal],
  );

  const countdown = useMemo(
    () => getReviewCountdown(stats.sessionNumber, pack.config.reviewRules),
    [stats.sessionNumber, pack.config.reviewRules],
  );

  const homeQuote = useMemo(() => {
    if (!pack.config.homeAppearance.showMotivationalHeader) {
      return null;
    }
    const { quote } = selectCircularQuote(
      pack.quotes,
      'home',
      stats.homeQuoteIndex,
      '',
    );
    return quote.text.trim().length > 0 ? quote.text : null;
  }, [
    pack.config.homeAppearance.showMotivationalHeader,
    pack.quotes,
    stats.homeQuoteIndex,
  ]);

  const hasCalculationQuestions = useMemo(
    () => pack.questions.some((question) => question.requiresCalculation),
    [pack.questions],
  );

  const { microInterval, macroInterval } = pack.config.reviewRules;

  const primaryButtonLabel =
    countdown.nextSessionType === 'macro_review'
      ? `Revisão Geral (${macroInterval})`
      : countdown.nextSessionType === 'micro_review'
        ? `Iniciar Revisão (${microInterval})`
        : 'Iniciar Sessão';

  const bgImageSrc = pack.config.homeAppearance.backgroundImage
    ? resolveBackgroundImageUrl(
        pack.config.homeAppearance.backgroundImage,
        pack.config.packId,
      )
    : null;

  const homeBg = pack.config.homeAppearance.backgroundHex ?? '#f8fafc';
  const homeAccent = pack.config.homeAppearance.accentHex ?? '#0f172a';
  const homeBorder = pack.config.homeAppearance.surfaceBorderHex ?? '#e2e8f0';

  return (
    <div
      className="relative flex min-h-dvh flex-col text-slate-900 transition-colors duration-300"
      style={{ backgroundColor: homeBg }}
    >
      {bgImageSrc ? (
        <>
          <div
            aria-hidden="true"
            className="pointer-events-none fixed inset-0 z-0"
            style={{
              backgroundImage: `url(${bgImageSrc})`,
              backgroundSize: 'cover',
              backgroundPosition: 'center',
              opacity: pack.config.homeAppearance.backgroundOpacity,
              mixBlendMode: pack.config.homeAppearance.backgroundBlendMode,
            }}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none fixed inset-0 z-0"
            style={{
              background: `linear-gradient(to bottom, ${homeBg}d9, ${homeBg}b3, ${homeBg}eb)`,
            }}
          />
        </>
      ) : null}

      <div className="relative z-10 mx-auto flex w-full max-w-lg flex-1 flex-col justify-between px-4 pb-8 pt-4 pt-safe pb-safe">
        <header className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1 space-y-1.5 pt-1">
            <p className="truncate text-xs font-bold uppercase tracking-wider text-slate-600">
              {pack.config.title}
            </p>
            {homeQuote ? (
              <p className="text-sm font-medium leading-snug text-slate-800">
                {homeQuote}
              </p>
            ) : null}
          </div>

          <button
            type="button"
            onClick={onOpenPackManager}
            aria-label="Gerenciar pacotes"
            title="Gerenciar pacotes"
            style={{ borderColor: homeBorder }}
            className="flex min-h-[48px] min-w-[48px] shrink-0 items-center justify-center rounded-2xl border bg-white/95 text-slate-700 shadow-sm transition hover:bg-slate-100 active:scale-[0.97]"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              className="h-5 w-5"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M12 3 4 7.5v9L12 21l8-4.5v-9L12 3Zm0 9 8-4.5M12 12v9M12 12 4 7.5"
              />
            </svg>
          </button>
        </header>

        <section
          aria-label="Ofensiva e revisões"
          style={{ borderColor: homeBorder }}
          className="my-5 rounded-3xl border bg-white/95 p-5 shadow-sm"
        >
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div
                aria-hidden="true"
                className={`flex h-12 w-12 items-center justify-center rounded-2xl ${
                  visualStreak > 0
                    ? 'bg-amber-100 text-amber-600'
                    : 'bg-slate-100 text-slate-500'
                }`}
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="currentColor"
                  className="h-7 w-7"
                >
                  <path d="M12.9 2.3a.75.75 0 0 0-1.2-.2C9.5 4.4 7 7.9 7 12.1a5 5 0 0 0 10 0c0-2.4-.9-4.5-2.1-6.2-.3-.5-1.1-.4-1.3.2-.2.7-.6 1.5-1.3 2 .4-1.8.8-3.8.6-5.8Z" />
                </svg>
              </div>
              <div>
                <p className="text-2xl font-extrabold leading-none text-slate-900">
                  {visualStreak}{' '}
                  <span className="text-sm font-semibold text-slate-600">
                    {visualStreak === 1 ? 'dia seguido' : 'dias seguidos'}
                  </span>
                </p>
                <p className="mt-1 text-xs font-medium text-slate-600">
                  Recorde: {stats.longestStreak}{' '}
                  {stats.longestStreak === 1 ? 'dia' : 'dias'} · Sessão{' '}
                  {stats.sessionNumber}
                </p>
              </div>
            </div>
          </div>

          <div
            className="mt-4 grid grid-cols-7 gap-1.5"
            aria-label="Atividade dos últimos 7 dias"
          >
            {last7Days.map((day) => (
              <div
                key={day.dateLocal}
                className="flex flex-col items-center gap-1.5"
              >
                <span
                  className={`text-[11px] font-semibold ${
                    day.isToday ? 'text-slate-900' : 'text-slate-500'
                  }`}
                >
                  {day.weekdayShort}
                </span>
                <div
                  title={day.dateLocal}
                  aria-label={`${day.weekdayShort}: ${
                    day.completed ? 'concluído' : 'pendente'
                  }`}
                  className={`flex h-9 w-9 items-center justify-center rounded-xl border text-xs font-bold ${
                    day.completed
                      ? 'border-emerald-600 bg-emerald-500 text-white'
                      : day.isToday
                        ? 'border-slate-900 bg-slate-100 text-slate-700'
                        : 'border-slate-200 bg-slate-50 text-slate-400'
                  }`}
                >
                  {day.completed ? (
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth={3}
                      className="h-4 w-4"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        d="m5 13 4 4L19 7"
                      />
                    </svg>
                  ) : (
                    <span>·</span>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="mt-4 grid grid-cols-2 gap-2 border-t border-slate-100 pt-3.5">
            <div className="rounded-xl bg-slate-50 px-3 py-2">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Revisão ({microInterval})
              </p>
              <p className="mt-0.5 text-sm font-bold text-slate-900">
                {countdown.sessionsUntilMicro === 0
                  ? 'Nesta sessão'
                  : countdown.sessionsUntilMicro === 1
                    ? 'Em 1 sessão'
                    : `Em ${countdown.sessionsUntilMicro} sessões`}
              </p>
            </div>
            <div className="rounded-xl bg-slate-50 px-3 py-2">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Geral ({macroInterval})
              </p>
              <p className="mt-0.5 text-sm font-bold text-slate-900">
                {countdown.sessionsUntilMacro === 0
                  ? 'Nesta sessão'
                  : countdown.sessionsUntilMacro === 1
                    ? 'Em 1 sessão'
                    : `Em ${countdown.sessionsUntilMacro} sessões`}
              </p>
            </div>
          </div>

          {curriculumSummary.total > 0 ? (
            <div className="mt-4 border-t border-slate-100 pt-3.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold uppercase tracking-wide text-slate-600">
                  Trilha de Estudo
                </p>
                <div className="flex items-center gap-3 text-[11px] font-bold text-slate-700">
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
                    {curriculumSummary.completed}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
                    {curriculumSummary.inProgress}
                  </span>
                  <span className="inline-flex items-center gap-1 text-slate-500">
                    <span className="h-2.5 w-2.5 rounded-full bg-slate-200" />
                    {curriculumSummary.locked}
                  </span>
                </div>
              </div>

              <div
                className="mt-2 flex gap-1"
                aria-label={`${curriculumSummary.completed} de ${curriculumSummary.total} etapas concluídas e ${curriculumSummary.inProgress} em progresso`}
              >
                {curriculumStatuses.map((topic) => (
                  <span
                    key={topic.topicId}
                    title={`${topic.order}. ${topic.title}`}
                    className={`h-2.5 flex-1 rounded-full ${
                      topic.status === 'completed'
                        ? 'bg-emerald-500'
                        : topic.status === 'in_progress'
                          ? 'bg-amber-400'
                          : 'bg-slate-200'
                    }`}
                  />
                ))}
              </div>

              <button
                type="button"
                onClick={() => setIsCurriculumOpen(true)}
                className="mt-3 flex min-h-[48px] w-full items-center justify-between rounded-2xl border border-slate-200 bg-slate-50/90 px-3.5 py-2 text-xs font-bold text-slate-800 transition hover:bg-slate-100 active:scale-[0.99]"
              >
                <span>
                  {curriculumSummary.completed}/{curriculumSummary.total} concluídas ·{' '}
                  {curriculumSummary.inProgress} em progresso
                </span>
                <span className="text-slate-600 underline-offset-2 hover:underline">
                  Ver trilha
                </span>
              </button>
            </div>
          ) : null}
        </section>

        <section
          aria-label="Ações de estudo"
          className="mx-auto flex w-[88%] max-w-[420px] flex-col gap-3"
        >
          {sessionError ? (
            <div
              role="alert"
              className="rounded-2xl border border-red-300 bg-red-50 px-4 py-3 text-sm font-medium text-red-900"
            >
              {sessionError}
            </div>
          ) : null}

          <button
            type="button"
            disabled={isStartingSession}
            onClick={() => onStartSession('daily', includeCalculations)}
            style={{ backgroundColor: homeAccent }}
            className="flex min-h-[60px] w-full items-center justify-center rounded-2xl px-5 py-3.5 text-base font-bold text-white shadow-md transition hover:opacity-95 active:scale-[0.99] disabled:opacity-60"
          >
            {isStartingSession ? 'Preparando sessão...' : primaryButtonLabel}
          </button>

          {hasCalculationQuestions ? (
            <>
              <label
                style={{ borderColor: homeBorder }}
                className="flex min-h-[48px] w-full cursor-pointer items-center gap-3 rounded-2xl border bg-white/95 px-4 py-2 text-sm font-semibold text-slate-800 shadow-xs transition hover:bg-slate-50"
              >
                <input
                  type="checkbox"
                  checked={includeCalculations}
                  disabled={isStartingSession}
                  onChange={(event) =>
                    onToggleIncludeCalculations(event.target.checked)
                  }
                  style={{ accentColor: homeAccent }}
                  className="h-5 w-5 shrink-0 rounded"
                />
                <span>Incluir contas à mão</span>
              </label>

              <button
                type="button"
                disabled={isStartingSession}
                onClick={() => onStartSession('calculation_only', true)}
                style={{ borderColor: homeAccent, color: homeAccent }}
                className="flex min-h-[52px] w-full items-center justify-center rounded-2xl border-2 bg-white/95 px-5 py-3 text-sm font-bold transition hover:bg-slate-50 active:scale-[0.99] disabled:opacity-60"
              >
                Apenas Contas à Mão
              </button>
            </>
          ) : null}
        </section>
      </div>

      <CurriculumModal
        isOpen={isCurriculumOpen}
        onClose={() => setIsCurriculumOpen(false)}
        pack={pack}
        statuses={curriculumStatuses}
        includeCalculations={includeCalculations}
      />
    </div>
  );
}
