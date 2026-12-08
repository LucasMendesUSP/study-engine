import { useEffect, useMemo } from 'react';
import type { DomainPack } from '../../../orchestrator/CONTRACTS';
import type { CurriculumTopicStatus } from '../../core/engine';

export interface CurriculumModalProps {
  isOpen: boolean;
  onClose: () => void;
  pack: DomainPack;
  statuses: CurriculumTopicStatus[];
  includeCalculations: boolean;
}

export function CurriculumModal({
  isOpen,
  onClose,
  pack,
  statuses,
  includeCalculations,
}: CurriculumModalProps) {
  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const titleByTopicId = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of statuses) {
      map.set(item.topicId, item.title);
    }
    return map;
  }, [statuses]);

  const counts = useMemo(() => {
    let completed = 0;
    let inProgress = 0;
    let locked = 0;
    for (const item of statuses) {
      if (item.status === 'completed') completed += 1;
      else if (item.status === 'in_progress') inProgress += 1;
      else locked += 1;
    }
    return { completed, inProgress, locked };
  }, [statuses]);

  const groupedStages = useMemo(() => {
    const groups: Array<{ stage: string; items: CurriculumTopicStatus[] }> = [];
    const byStage = new Map<string, CurriculumTopicStatus[]>();

    for (const item of statuses) {
      const stageName = item.stage ?? 'Trilha de Estudo';
      let bucket = byStage.get(stageName);
      if (bucket === undefined) {
        bucket = [];
        byStage.set(stageName, bucket);
        groups.push({ stage: stageName, items: bucket });
      }
      bucket.push(item);
    }

    return groups;
  }, [statuses]);

  if (!isOpen) {
    return null;
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="curriculum-modal-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="flex max-h-[88dvh] w-full max-w-lg flex-col rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div>
            <h2
              id="curriculum-modal-title"
              className="text-lg font-extrabold text-slate-900"
            >
              Trilha de Estudo
            </h2>
            <p className="mt-0.5 text-xs font-medium text-slate-600">
              {includeCalculations
                ? 'Modo completo (conceitual + contas à mão)'
                : 'Modo conceitual (sem contas à mão)'}
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar trilha de estudo"
            className="flex min-h-[48px] min-w-[48px] shrink-0 items-center justify-center rounded-2xl border border-slate-200 bg-slate-50 text-slate-700 transition hover:bg-slate-100"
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
                d="M6 18 18 6M6 6l12 12"
              />
            </svg>
          </button>
        </header>

        <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 bg-slate-50/70 px-5 py-3 text-xs font-bold">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-2.5 py-1 text-emerald-900">
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
            {counts.completed}{' '}
            {counts.completed === 1 ? 'concluída' : 'concluídas'}
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-2.5 py-1 text-amber-950">
            <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
            {counts.inProgress} em progresso
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-200 px-2.5 py-1 text-slate-700">
            <span className="h-2.5 w-2.5 rounded-full bg-slate-400" />
            {counts.locked}{' '}
            {counts.locked === 1 ? 'bloqueada' : 'bloqueadas'}
          </span>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4 pb-safe">
          {groupedStages.map((group) => (
            <section key={group.stage} className="space-y-2.5">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                {group.stage}
              </h3>

              <ul className="space-y-2">
                {group.items.map((item) => {
                  const subject =
                    item.subjectId !== null
                      ? pack.config.subjects[item.subjectId]
                      : undefined;

                  const cardClasses =
                    item.status === 'completed'
                      ? 'border-emerald-300 bg-emerald-50/85'
                      : item.status === 'in_progress'
                        ? 'border-amber-300 bg-amber-50/90'
                        : 'border-slate-200 bg-slate-50 opacity-85';

                  const statusBadgeClasses =
                    item.status === 'completed'
                      ? 'bg-emerald-600 text-white'
                      : item.status === 'in_progress'
                        ? 'bg-amber-400 text-slate-950'
                        : 'bg-slate-200 text-slate-700';

                  const statusLabel =
                    item.status === 'completed'
                      ? item.hasQuestionsInPool
                        ? 'Concluído'
                        : 'Sem contas'
                      : item.status === 'in_progress'
                        ? 'Em progresso'
                        : 'Bloqueado';

                  const missingTitles = item.missingPrerequisites.map(
                    (id) => titleByTopicId.get(id) ?? id,
                  );

                  return (
                    <li
                      key={item.topicId}
                      className={`rounded-2xl border p-3.5 transition ${cardClasses}`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="inline-flex h-6 min-w-[24px] items-center justify-center rounded-full bg-white px-1.5 text-xs font-extrabold text-slate-800 shadow-2xs">
                            {item.order}
                          </span>
                          {subject ? (
                            <span
                              className="inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-bold text-white"
                              style={{ backgroundColor: subject.primaryHex }}
                            >
                              {subject.name}
                            </span>
                          ) : null}
                        </div>

                        <span
                          className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-[11px] font-extrabold ${statusBadgeClasses}`}
                        >
                          {statusLabel}
                        </span>
                      </div>

                      <p className="mt-2 text-sm font-bold leading-snug text-slate-900">
                        {item.title}
                      </p>

                      {item.hasQuestionsInPool ? (
                        <p className="mt-1 text-xs font-medium text-slate-700">
                          Dominadas: {item.masteredInPool}/{item.totalInPool}{' '}
                          (meta para destravar: {item.requiredCount})
                        </p>
                      ) : (
                        <p className="mt-1 text-xs font-medium text-slate-600">
                          Sem questões de cálculo neste módulo (não bloqueia próximas etapas).
                        </p>
                      )}

                      {missingTitles.length > 0 ? (
                        <p className="mt-1.5 rounded-xl bg-white/80 px-2.5 py-1.5 text-xs font-semibold text-slate-700">
                          Requer: {missingTitles.join(' · ')}
                        </p>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
