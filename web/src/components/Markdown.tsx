import { useMemo, type ReactNode } from 'react';
import { parseMarkdown, type Span } from '@/lib/markdown';

/**
 * El cuerpo de la parada como elementos de React, nunca como HTML inyectado:
 * el markdown se resuelve en `@/lib/markdown` y aquí solo se pintan los trozos.
 */
export function Markdown({ body }: { body: string }) {
  const paragraphs = useMemo(() => parseMarkdown(body), [body]);

  return (
    <div className="flex flex-col gap-3 text-[15px] leading-[1.6] text-pretty text-body md:text-base md:leading-[1.625]">
      {paragraphs.map((spans, index) => (
        <p key={index}>{spans.map(renderSpan)}</p>
      ))}
    </div>
  );
}

function renderSpan(span: Span, index: number): ReactNode {
  switch (span.type) {
    case 'strong':
      return (
        <strong key={index} className="font-semibold text-title">
          {span.text}
        </strong>
      );
    case 'em':
      return <em key={index}>{span.text}</em>;
    case 'link':
      return (
        <a
          key={index}
          href={span.href}
          target="_blank"
          rel="noreferrer"
          className="text-ui underline underline-offset-2 hover:text-white"
        >
          {span.text}
        </a>
      );
    case 'text':
      return span.text;
  }
}
