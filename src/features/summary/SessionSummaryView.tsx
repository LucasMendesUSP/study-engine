import { useMemo } from 'react';
import type {
  DomainPack,
  Quote,
  SessionMode,
  UserStats,
} from '../../../orchestrator/CONTRACTS';
import { resolveSessionType } from '../../core/engine';

export interface SessionSummaryViewProps {
  pack: DomainPack;
  stats: UserStats;
  mode: SessionMode;
  includeCalculations: boolean;
  completedQuote: Quote | null;
  isStartingSession: boolean;
  onStartAnother: (mode: SessionMode, includeCalculations: boolean) => void;
  onReturnHome: () => void;
}

export function SessionSummaryView({
  pack,
  stats,
  mode,
  includeCalculations,
  completedQuote,
  isStartingSession,
  onStartAnother,
  onReturnHome,
}: SessionSummaryViewProps) {
  const nextSessionType = useMemo(
    () => resolveSessionType(stats.sessionNumber, pack.config.reviewRules, mode),
    [stats.sessionNumber, pack.config.reviewRules, mode],
  );

  const primaryLabel =
    mode === 'daily' &&
    (nextSessionType === 'micro_review' || nextSessionType === 'macro_review')
      ? 'Iniciar Revisão'
      : 'Mais uma bateria';

  const quoteText =
    completedQuote?.text ?? pack.config.homeAppearance.fallbackEndQuote;

  const homeBg = pack.config.homeAppearance.backgroundHex ?? '#f8fafc';
  const homeAccent = pack.config.homeAppearance.accentHex ?? '#0f172a';
  const homeBorder = pack.config.homeAppearance.surfaceBorderHex ?? '#cbd5e1';

  return (
    <div
      className="flex min-h-dvh flex-col text-slate-900 transition-colors duration-300"
      style={{ backgroundColor: homeBg }}
    >
      <main className="mx-auto flex w-full max-w-lg flex-1 flex-col items-center justify-center px-5 py-10 pt-safe pb-safe">
        <div className="flex w-full flex-col items-center text-center">
          <div
            aria-hidden="true"
            className="mb-5 flex h-16 w-16 items-center justify-center rounded-3xl bg-emerald-100 text-emerald-700"
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={2.5}
              className="h-9 w-9"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="m5 13 4 4L19 7"
              />
            </svg>
          </div>

          <h1 className="text-5xl font-black tracking-tight text-slate-900">
            FIM
          </h1>

          <p className="mx-auto mt-5 max-w-[340px] text-center text-sm leading-relaxed text-slate-700 sm:text-base">
            {quoteText}
          </p>
        </div>

        <div className="mt-10 flex w-[88%] max-w-[420px] flex-col gap-3">
          <button
            type="button"
            disabled={isStartingSession}
            onClick={() => onStartAnother(mode, includeCalculations)}
            style={{ backgroundColor: homeAccent }}
            className="flex min-h-[52px] w-full items-center justify-center rounded-2xl px-5 py-3.5 text-base font-bold text-white shadow-md transition hover:opacity-95 active:scale-[0.99] disabled:opacity-60"
          >
            {isStartingSession ? 'Preparando...' : primaryLabel}
          </button>

          <button
            type="button"
            disabled={isStartingSession}
            onClick={onReturnHome}
            style={{ borderColor: homeBorder }}
            className="flex min-h-[52px] w-full items-center justify-center rounded-2xl border-2 bg-white px-5 py-3.5 text-base font-bold text-slate-900 transition hover:bg-slate-50 active:scale-[0.99] disabled:opacity-60"
          >
            Tela inicial
          </button>
        </div>
      </main>
    </div>
  );
}
