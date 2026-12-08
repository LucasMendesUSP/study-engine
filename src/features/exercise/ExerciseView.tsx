import { useMemo } from 'react';
import type {
  DomainPack,
  Question,
  QuestionOption,
  SessionRuntimeState,
} from '../../../orchestrator/CONTRACTS';
import { MathText, VisualMediaRenderer } from '../../core/renderers';
import { useSubjectTheme } from '../../core/theme';
import { FormulaBottomSheet } from './FormulaBottomSheet';
import { ProgressBar } from './ProgressBar';

export interface ExerciseViewProps {
  pack: DomainPack;
  runtime: SessionRuntimeState;
  question: Question;
  isSubmitting: boolean;
  onSelectOption: (optionId: string) => void;
  onAcknowledgeFeedback: () => void;
  onSetFormulaDrawerOpen: (isOpen: boolean) => void;
  onExitSession: () => void;
}

const OPTION_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'] as const;

export function ExerciseView({
  pack,
  runtime,
  question,
  isSubmitting,
  onSelectOption,
  onAcknowledgeFeedback,
  onSetFormulaDrawerOpen,
  onExitSession,
}: ExerciseViewProps) {
  const subject = useSubjectTheme(question.subjectId);

  const topicFormulas = pack.formulas[question.topicId];
  const hasFormulas = (topicFormulas?.formulas.length ?? 0) > 0;
  const topicTitle =
    topicFormulas?.topicTitle ??
    pack.primers[question.topicId]?.title ??
    question.topicId;

  const orderedOptions = useMemo<QuestionOption[]>(() => {
    const byId = new Map(question.options.map((opt) => [opt.id, opt]));
    const resolved: QuestionOption[] = [];

    for (const optionId of runtime.displayedOptionIds) {
      const found = byId.get(optionId);
      if (found !== undefined) {
        resolved.push(found);
      }
    }

    if (resolved.length === 0) {
      return question.options;
    }

    return resolved;
  }, [question.options, runtime.displayedOptionIds]);

  const selectedOption = useMemo(
    () =>
      orderedOptions.find((opt) => opt.id === runtime.selectedOptionId) ?? null,
    [orderedOptions, runtime.selectedOptionId],
  );

  const isAnswering = runtime.state === 'answering';
  const isFeedbackCorrect = runtime.state === 'feedback_correct';
  const isFeedbackWrong = runtime.state === 'feedback_wrong';

  return (
    <div
      className="flex min-h-dvh flex-col text-slate-900 transition-colors duration-300"
      style={{ backgroundColor: subject.surfaceHex }}
    >
      <header
        className="sticky top-0 z-20 border-b px-4 py-2.5 pt-safe backdrop-blur-sm transition-colors duration-300"
        style={{
          backgroundColor: `${subject.surfaceHex}f0`,
          borderColor: subject.borderHex,
        }}
      >
        <div className="mx-auto flex w-full max-w-lg items-center gap-3">
          <button
            type="button"
            onClick={onExitSession}
            aria-label="Voltar à tela inicial"
            title="Voltar à tela inicial"
            className="flex min-h-[48px] min-w-[48px] shrink-0 items-center justify-center rounded-2xl border border-slate-200 bg-white text-slate-700 transition hover:bg-slate-100 active:scale-[0.97]"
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
                d="M15 18l-6-6 6-6"
              />
            </svg>
          </button>

          <ProgressBar
            slots={runtime.slots}
            activeQuestionId={question.id}
          />
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-lg flex-1 flex-col gap-4 px-4 pb-10 pt-4 pb-safe">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className="inline-flex items-center rounded-full px-3 py-1 text-xs font-bold text-white"
            style={{ backgroundColor: subject.primaryHex }}
          >
            {subject.name}
          </span>
          <span className="text-sm font-semibold text-slate-700">
            {topicTitle}
          </span>
        </div>

        <section
          aria-label="Enunciado da questão"
          className="text-base leading-relaxed text-slate-900"
        >
          <MathText text={question.statement} />
        </section>

        <VisualMediaRenderer
          media={question.media}
          packId={pack.config.packId}
          subject={subject}
        />

        <section aria-label="Alternativas" className="flex flex-col gap-2.5">
          {orderedOptions.map((option, index) => {
            const isSelected = runtime.selectedOptionId === option.id;
            const letter = OPTION_LETTERS[index] ?? String(index + 1);

            let buttonStyle =
              'border-slate-300 bg-white text-slate-900 hover:border-slate-400 hover:bg-slate-50';
            let badgeStyle = 'bg-slate-100 text-slate-800 border-slate-300';

            if (!isAnswering && isSelected && isFeedbackCorrect) {
              buttonStyle =
                'border-emerald-600 bg-emerald-50 text-emerald-950 ring-1 ring-emerald-600';
              badgeStyle = 'bg-emerald-600 text-white border-emerald-600';
            } else if (!isAnswering && isSelected && isFeedbackWrong) {
              buttonStyle =
                'border-red-600 bg-red-50 text-red-950 ring-1 ring-red-600';
              badgeStyle = 'bg-red-600 text-white border-red-600';
            } else if (!isAnswering) {
              buttonStyle = 'border-slate-200 bg-white/75 text-slate-600';
              badgeStyle = 'bg-slate-100 text-slate-500 border-slate-200';
            }

            return (
              <button
                key={option.id}
                type="button"
                disabled={!isAnswering || isSubmitting}
                onClick={() => onSelectOption(option.id)}
                className={`flex min-h-[52px] w-full items-start gap-3 rounded-xl border-2 px-3.5 py-3 text-left text-sm leading-snug transition active:scale-[0.99] disabled:active:scale-100 ${buttonStyle}`}
              >
                <span
                  aria-hidden="true"
                  className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border text-xs font-extrabold ${badgeStyle}`}
                >
                  {letter}
                </span>
                <span className="min-w-0 flex-1 pt-0.5 font-medium">
                  <MathText text={option.text} />
                </span>
              </button>
            );
          })}
        </section>

        {hasFormulas ? (
          <button
            type="button"
            onClick={() => onSetFormulaDrawerOpen(true)}
            className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl border-2 bg-white px-4 py-2.5 text-sm font-bold transition hover:bg-slate-50 active:scale-[0.99]"
            style={{
              borderColor: subject.borderHex,
              color: subject.textOnSurfaceHex,
            }}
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
                d="M4 7h16M7 12h10M9 17h6"
              />
            </svg>
            <span>Equações</span>
          </button>
        ) : null}

        {isFeedbackCorrect ? (
          <section
            aria-label="Explicação da resposta correta"
            className="mt-1 space-y-3 rounded-3xl border-2 bg-white/95 p-4 shadow-sm"
            style={{
              borderColor: subject.borderHex,
              color: subject.textOnSurfaceHex,
            }}
          >
            <div className="flex items-center gap-2">
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-emerald-600 text-white">
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2.5}
                  className="h-4 w-4"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="m5 13 4 4L19 7"
                  />
                </svg>
              </span>
              <h2 className="text-base font-extrabold text-emerald-900">
                Resposta correta!
              </h2>
            </div>

            <div className="text-sm leading-relaxed text-slate-900">
              <MathText text={question.correctExplanation.summary} />
            </div>

            <VisualMediaRenderer
              media={question.correctExplanation.visual}
              packId={pack.config.packId}
              subject={subject}
            />

            {question.correctExplanation.referenceNote ? (
              <p className="rounded-xl bg-white/80 px-3 py-2 text-xs font-medium text-slate-700">
                {question.correctExplanation.referenceNote}
              </p>
            ) : null}

            <button
              type="button"
              onClick={onAcknowledgeFeedback}
              className="flex min-h-[52px] w-full items-center justify-center rounded-2xl px-5 py-3 text-base font-bold text-white shadow-md transition active:scale-[0.99]"
              style={{ backgroundColor: subject.primaryHex }}
            >
              Próximo exercício
            </button>
          </section>
        ) : null}

        {isFeedbackWrong && selectedOption ? (
          <section
            aria-label="Explicação do erro"
            className="mt-1 space-y-3 rounded-3xl border-2 border-red-300 bg-red-50 p-4 text-red-950 shadow-sm"
          >
            <div className="flex items-center gap-2">
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-red-600 text-white">
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2.5}
                  className="h-4 w-4"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M6 18 18 6M6 6l12 12"
                  />
                </svg>
              </span>
              <h2 className="text-base font-extrabold text-red-900">
                Ainda não é essa
              </h2>
            </div>

            {selectedOption.wrongExplanation ? (
              <div className="text-sm leading-relaxed text-slate-900">
                <MathText text={selectedOption.wrongExplanation} />
              </div>
            ) : null}

            <button
              type="button"
              onClick={onAcknowledgeFeedback}
              className="flex min-h-[52px] w-full items-center justify-center rounded-2xl bg-slate-900 px-5 py-3 text-base font-bold text-white shadow-md transition hover:bg-slate-800 active:scale-[0.99]"
            >
              Entendi, seguir na fila
            </button>
          </section>
        ) : null}
      </main>

      <FormulaBottomSheet
        isOpen={runtime.isFormulaDrawerOpen}
        topicFormulas={topicFormulas}
        subject={subject}
        onClose={() => onSetFormulaDrawerOpen(false)}
      />
    </div>
  );
}
