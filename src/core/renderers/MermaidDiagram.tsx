import { useEffect, useId, useRef, useState } from 'react';
import mermaid from 'mermaid';
import type { SubjectTheme } from '../../../orchestrator/CONTRACTS.ts';

let mermaidRenderQueue: Promise<void> = Promise.resolve();

function enqueueMermaidRender<T>(task: () => Promise<T>): Promise<T> {
  const run = mermaidRenderQueue.then(task, task);
  mermaidRenderQueue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

export interface MermaidDiagramProps {
  payload: string;
  subject: SubjectTheme;
  caption?: string | undefined;
  className?: string | undefined;
}

export function MermaidDiagram({
  payload,
  subject,
  caption,
  className,
}: MermaidDiagramProps) {
  const reactId = useId();
  const renderCounterRef = useRef(0);
  const [svg, setSvg] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    renderCounterRef.current += 1;
    const sanitizedBase = reactId.replace(/[^a-zA-Z0-9_-]/g, '') || 'diagram';
    const uniqueId = `mermaid-${sanitizedBase}-${renderCounterRef.current}`;

    setSvg(null);
    setErrorMessage(null);

    enqueueMermaidRender(async () => {
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: 'strict',
        theme: 'base',
        themeVariables: {
          primaryColor: subject.surfaceHex,
          primaryBorderColor: subject.primaryHex,
          primaryTextColor: subject.textOnSurfaceHex,
          lineColor: subject.primaryHex,
          secondaryColor: subject.surfaceHex,
          tertiaryColor: '#ffffff',
        },
      });
      return mermaid.render(uniqueId, payload);
    })
      .then((result) => {
        if (!cancelled) {
          setSvg(result.svg);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          const message =
            err instanceof Error ? err.message : 'Erro ao renderizar diagrama.';
          setErrorMessage(message);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    payload,
    reactId,
    subject.primaryHex,
    subject.surfaceHex,
    subject.textOnSurfaceHex,
  ]);

  const figureClass = className ? `w-full ${className}` : 'w-full';

  return (
    <figure className={figureClass}>
      <div
        className="w-full overflow-x-auto rounded-xl border p-3"
        style={{
          backgroundColor: subject.surfaceHex,
          borderColor: subject.borderHex,
        }}
      >
        {errorMessage ? (
          <div
            role="img"
            aria-label={caption ?? 'Diagrama visual indisponível'}
            className="space-y-2 text-sm"
            style={{ color: subject.textOnSurfaceHex }}
          >
            <p className="font-medium">
              Não foi possível renderizar o diagrama.
            </p>
            <pre className="overflow-x-auto whitespace-pre-wrap rounded-lg bg-white/80 p-2 text-xs">
              {payload}
            </pre>
          </div>
        ) : svg ? (
          <div
            role="img"
            aria-label={caption ?? 'Diagrama ilustrativo'}
            className="flex justify-center [&_svg]:h-auto [&_svg]:max-w-full"
            dangerouslySetInnerHTML={{ __html: svg }}
          />
        ) : (
          <div
            aria-busy="true"
            aria-label="Carregando diagrama"
            className="flex min-h-[120px] items-center justify-center text-xs opacity-70"
            style={{ color: subject.textOnSurfaceHex }}
          >
            Renderizando diagrama...
          </div>
        )}
      </div>
      {caption ? (
        <figcaption
          className="mt-1.5 text-center text-xs opacity-80"
          style={{ color: subject.textOnSurfaceHex }}
        >
          {caption}
        </figcaption>
      ) : null}
    </figure>
  );
}
