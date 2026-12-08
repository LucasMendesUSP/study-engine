import { useEffect, useId } from 'react';
import type { SubjectTheme, TopicFormulas } from '../../../orchestrator/CONTRACTS';
import { FormulaBlock } from '../../core/renderers';

export interface FormulaBottomSheetProps {
  isOpen: boolean;
  topicFormulas: TopicFormulas | undefined;
  subject: SubjectTheme;
  onClose: () => void;
}

export function FormulaBottomSheet({
  isOpen,
  topicFormulas,
  subject,
  onClose,
}: FormulaBottomSheetProps) {
  const titleId = useId();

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
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen || !topicFormulas || topicFormulas.formulas.length === 0) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/55 backdrop-blur-[2px]"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="flex max-h-[82dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border-t border-slate-200 bg-white text-slate-900 shadow-2xl"
      >
        <div className="flex justify-center pt-2.5">
          <span
            aria-hidden="true"
            className="h-1.5 w-12 rounded-full bg-slate-300"
          />
        </div>

        <header className="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-3">
          <div className="min-w-0">
            <p
              className="text-[11px] font-bold uppercase tracking-wider"
              style={{ color: subject.primaryHex }}
            >
              Formulário do tópico
            </p>
            <h2
              id={titleId}
              className="truncate text-base font-extrabold text-slate-900"
            >
              {topicFormulas.topicTitle}
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar equações"
            className="flex min-h-[48px] min-w-[48px] shrink-0 items-center justify-center rounded-2xl border border-slate-200 bg-slate-50 text-slate-700 transition hover:bg-slate-100 active:scale-[0.98]"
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

        <div className="flex-1 space-y-3 overflow-y-auto px-5 py-4 pb-safe">
          {topicFormulas.formulas.map((formula, index) => (
            <div
              key={`${formula.label}-${index}`}
              className="rounded-2xl border p-4"
              style={{
                backgroundColor: subject.surfaceHex,
                borderColor: subject.borderHex,
                color: subject.textOnSurfaceHex,
              }}
            >
              <p className="text-xs font-bold uppercase tracking-wide opacity-90">
                {formula.label}
              </p>
              <div className="mt-2 rounded-xl bg-white/90 px-3 py-2 text-slate-900">
                <FormulaBlock latex={formula.latex} />
              </div>
              {formula.variablesNote ? (
                <p className="mt-2 text-xs leading-relaxed opacity-90">
                  {formula.variablesNote}
                </p>
              ) : null}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
