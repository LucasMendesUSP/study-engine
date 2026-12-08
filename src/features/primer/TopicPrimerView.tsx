import type { TopicPrimer } from '../../../orchestrator/CONTRACTS';
import { MathText, VisualMediaRenderer } from '../../core/renderers';
import { useSubjectTheme } from '../../core/theme';

export interface TopicPrimerViewProps {
  primer: TopicPrimer;
  packId: string;
  onConfirm: () => void;
}

export function TopicPrimerView({
  primer,
  packId,
  onConfirm,
}: TopicPrimerViewProps) {
  const subject = useSubjectTheme(primer.subjectId);

  return (
    <div
      className="flex min-h-dvh flex-col text-slate-900 transition-colors duration-300"
      style={{ backgroundColor: subject.surfaceHex }}
    >
      <main className="mx-auto flex w-full max-w-lg flex-1 flex-col px-4 pb-28 pt-5 pt-safe">
        <article
          className="flex flex-1 flex-col gap-5 rounded-3xl border-2 bg-white/80 p-5 shadow-sm"
          style={{
            borderColor: subject.borderHex,
            color: subject.textOnSurfaceHex,
          }}
        >
          <header className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className="inline-flex items-center rounded-full px-3 py-1 text-xs font-bold text-white"
                style={{ backgroundColor: subject.primaryHex }}
              >
                {subject.name}
              </span>
              <span className="text-xs font-semibold uppercase tracking-wide opacity-80">
                Novo tópico
              </span>
            </div>

            <h1 className="text-xl font-extrabold leading-tight tracking-tight">
              {primer.title}
            </h1>
          </header>

          <section aria-label="Intuição prática" className="text-base leading-relaxed">
            <MathText text={primer.practicalIntuition} />
          </section>

          <VisualMediaRenderer
            media={primer.visual}
            packId={packId}
            subject={subject}
          />

          <section aria-label="Âncoras rápidas" className="space-y-2.5">
            <h2 className="text-xs font-bold uppercase tracking-wider opacity-80">
              Pontos-chave
            </h2>
            <ul className="space-y-2">
              {primer.keyAnchors.map((anchor, index) => (
                <li
                  key={index}
                  className="flex items-start gap-3 rounded-2xl border bg-white/85 px-3.5 py-3 text-sm leading-snug text-slate-900"
                  style={{ borderColor: subject.borderHex }}
                >
                  <span
                    aria-hidden="true"
                    className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white"
                    style={{ backgroundColor: subject.primaryHex }}
                  >
                    {index + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <MathText text={anchor} />
                  </div>
                </li>
              ))}
            </ul>
          </section>
        </article>
      </main>

      <div
        className="fixed inset-x-0 bottom-0 z-20 border-t bg-white/90 px-4 py-3 pb-safe backdrop-blur-sm"
        style={{ borderColor: subject.borderHex }}
      >
        <div className="mx-auto w-full max-w-lg">
          <button
            type="button"
            onClick={onConfirm}
            className="flex min-h-[52px] w-full items-center justify-center rounded-2xl px-5 py-3 text-base font-bold text-white shadow-md transition active:scale-[0.99]"
            style={{ backgroundColor: subject.primaryHex }}
          >
            Começar exercícios
          </button>
        </div>
      </div>
    </div>
  );
}
