import { useMemo } from 'react';
import katex from 'katex';
import 'katex/contrib/mhchem';
import 'katex/dist/katex.min.css';

type MathSegment =
  | { kind: 'text'; value: string }
  | { kind: 'inline'; latex: string }
  | { kind: 'display'; latex: string };

function findClosingDoubleDollar(text: string, startIndex: number): number {
  let j = startIndex;
  while (j < text.length) {
    if (text[j] === '\\' && text[j + 1] === '$') {
      j += 2;
      continue;
    }
    if (text[j] === '$' && text[j + 1] === '$') {
      return j;
    }
    j += 1;
  }
  return -1;
}

function findClosingSingleDollar(text: string, startIndex: number): number {
  let j = startIndex;
  while (j < text.length) {
    if (text[j] === '\\' && text[j + 1] === '$') {
      j += 2;
      continue;
    }
    if (text[j] === '$') {
      return j;
    }
    j += 1;
  }
  return -1;
}

function parseMathSegments(text: string): MathSegment[] {
  const segments: MathSegment[] = [];
  let textBuffer = '';
  let i = 0;

  const flushText = () => {
    if (textBuffer.length > 0) {
      segments.push({ kind: 'text', value: textBuffer });
      textBuffer = '';
    }
  };

  while (i < text.length) {
    const ch = text[i];
    const next = text[i + 1];

    if (ch === '\\' && next === '$') {
      textBuffer += '$';
      i += 2;
      continue;
    }

    if (ch === '$') {
      if (next === '$') {
        const closeIndex = findClosingDoubleDollar(text, i + 2);
        if (closeIndex !== -1) {
          flushText();
          segments.push({
            kind: 'display',
            latex: text.slice(i + 2, closeIndex).trim(),
          });
          i = closeIndex + 2;
          continue;
        }
        textBuffer += '$$';
        i += 2;
        continue;
      }

      const closeIndex = findClosingSingleDollar(text, i + 1);
      if (closeIndex !== -1 && closeIndex > i + 1) {
        flushText();
        segments.push({
          kind: 'inline',
          latex: text.slice(i + 1, closeIndex).trim(),
        });
        i = closeIndex + 1;
        continue;
      }

      textBuffer += '$';
      i += 1;
      continue;
    }

    if (ch !== undefined) {
      textBuffer += ch;
    }
    i += 1;
  }

  flushText();
  return segments;
}

function renderLatexToHtml(latex: string, displayMode: boolean): string {
  return katex.renderToString(latex, {
    displayMode,
    throwOnError: false,
    strict: false,
  });
}

export interface MathTextProps {
  text: string;
  className?: string | undefined;
}

export function MathText({ text, className }: MathTextProps) {
  const rendered = useMemo(() => {
    const segments = parseMathSegments(text);
    let hasDisplay = false;
    const nodes = segments.map((segment) => {
      if (segment.kind === 'text') {
        return segment;
      }
      if (segment.kind === 'display') {
        hasDisplay = true;
        return {
          kind: 'display' as const,
          html: renderLatexToHtml(segment.latex, true),
        };
      }
      return {
        kind: 'inline' as const,
        html: renderLatexToHtml(segment.latex, false),
      };
    });
    return { hasDisplay, nodes };
  }, [text]);

  const Container = rendered.hasDisplay ? 'div' : 'span';

  return (
    <Container className={className}>
      {rendered.nodes.map((node, index) => {
        if (node.kind === 'text') {
          return <span key={index}>{node.value}</span>;
        }
        if (node.kind === 'display') {
          return (
            <div
              key={index}
              className="my-2 max-w-full overflow-x-auto overflow-y-hidden py-1"
              dangerouslySetInnerHTML={{ __html: node.html }}
            />
          );
        }
        return (
          <span
            key={index}
            className="inline-block max-w-full overflow-x-auto overflow-y-hidden align-middle"
            dangerouslySetInnerHTML={{ __html: node.html }}
          />
        );
      })}
    </Container>
  );
}

export interface FormulaBlockProps {
  latex: string;
  className?: string | undefined;
}

export function FormulaBlock({ latex, className }: FormulaBlockProps) {
  const html = useMemo(() => renderLatexToHtml(latex, true), [latex]);

  return (
    <div
      className={
        className
          ? `max-w-full overflow-x-auto overflow-y-hidden py-1 ${className}`
          : 'max-w-full overflow-x-auto overflow-y-hidden py-1'
      }
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
