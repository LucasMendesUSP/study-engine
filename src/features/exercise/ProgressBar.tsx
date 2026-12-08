import type { ProgressSlot, SlotStatus } from '../../../orchestrator/CONTRACTS';

export interface ProgressBarProps {
  slots: ProgressSlot[];
  activeQuestionId: string | null;
}

const SLOT_COLORS: Record<SlotStatus, string> = {
  unseen: '#cbd5e1',
  missed: '#ef4444',
  mastered: '#10b981',
};

const SLOT_LABELS: Record<SlotStatus, string> = {
  unseen: 'não respondida',
  missed: 'errou, voltará na fila',
  mastered: 'acertou',
};

export function ProgressBar({ slots, activeQuestionId }: ProgressBarProps) {
  const masteredCount = slots.filter((s) => s.status === 'mastered').length;

  return (
    <div
      role="group"
      aria-label={`Progresso da sessão: ${masteredCount} de ${slots.length} dominadas`}
      className="flex flex-1 items-center gap-1.5"
    >
      {slots.map((slot, index) => {
        const isActive =
          activeQuestionId !== null && slot.questionId === activeQuestionId;

        return (
          <div
            key={slot.questionId}
            aria-label={`Questão ${index + 1}: ${SLOT_LABELS[slot.status]}${
              isActive ? ' (atual)' : ''
            }`}
            aria-current={isActive ? 'step' : undefined}
            className="h-3.5 min-w-[8px] flex-1 rounded-[6px] transition-colors"
            style={{
              backgroundColor: SLOT_COLORS[slot.status],
              border: isActive ? '2px solid #000000' : '2px solid transparent',
            }}
          />
        );
      })}
    </div>
  );
}
