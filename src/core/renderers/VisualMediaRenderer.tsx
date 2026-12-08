import type { SubjectTheme, VisualMedia } from '../../../orchestrator/CONTRACTS.ts';
import { ChartRenderer } from './ChartRenderer';
import { MermaidDiagram } from './MermaidDiagram';

function resolveMediaSrc(src: string, packId: string): string {
  if (
    src.startsWith('http://') ||
    src.startsWith('https://') ||
    src.startsWith('data:') ||
    src.startsWith('/')
  ) {
    return src;
  }
  const baseUrl = import.meta.env.BASE_URL.endsWith('/')
    ? import.meta.env.BASE_URL
    : `${import.meta.env.BASE_URL}/`;
  const normalizedSrc = src.startsWith('./') ? src.slice(2) : src;
  return `${baseUrl}packs/${encodeURIComponent(packId)}/${normalizedSrc}`;
}

export interface VisualMediaRendererProps {
  media?: VisualMedia | undefined;
  packId: string;
  subject: SubjectTheme;
  className?: string | undefined;
}

export function VisualMediaRenderer({
  media,
  packId,
  subject,
  className,
}: VisualMediaRendererProps) {
  if (!media || media.type === 'none') {
    return null;
  }

  switch (media.type) {
    case 'image': {
      const resolvedSrc = resolveMediaSrc(media.src, packId);
      const figureClass = className ? `w-full ${className}` : 'w-full';
      return (
        <figure className={figureClass}>
          <div
            className="overflow-hidden rounded-xl border p-2"
            style={{
              backgroundColor: subject.surfaceHex,
              borderColor: subject.borderHex,
            }}
          >
            <img
              src={resolvedSrc}
              alt={media.alt}
              className="mx-auto max-h-72 w-full rounded-lg object-contain"
              loading="lazy"
            />
          </div>
          {media.caption ? (
            <figcaption
              className="mt-1.5 text-center text-xs opacity-80"
              style={{ color: subject.textOnSurfaceHex }}
            >
              {media.caption}
            </figcaption>
          ) : null}
        </figure>
      );
    }
    case 'mermaid':
      return (
        <MermaidDiagram
          payload={media.payload}
          subject={subject}
          caption={media.caption}
          className={className}
        />
      );
    case 'chart':
      return (
        <ChartRenderer
          media={media}
          subject={subject}
          className={className}
        />
      );
    default: {
      const _exhaustive: never = media;
      return _exhaustive;
    }
  }
}
