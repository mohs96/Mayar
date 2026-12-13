import React from 'react';
import ReactMarkdown from 'react-markdown';
import remarkMath from 'remark-math';
import remarkGfm from 'remark-gfm';
import rehypeKatex from 'rehype-katex';
import { ensureLatexDelimited, normalizeMathMarkdown } from '../../lib/mathFormatting';

interface MathMarkdownProps {
  content: string;
  className?: string;
  inline?: boolean;
  mathOnlyDisplay?: boolean;
}

function safeUrlTransform(url: string): string {
  const trimmed = String(url || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/') || trimmed.startsWith('#')) return trimmed;
  try {
    const parsed = new URL(trimmed, 'https://miyar.edu.iq');
    const proto = parsed.protocol.toLowerCase();
    if (proto === 'http:' || proto === 'https:' || proto === 'mailto:') {
      return trimmed;
    }
    return '';
  } catch {
    return '';
  }
}

const SAFE_MARKDOWN_COMPONENTS = {
  a: ({ href, children, ...props }: any) => {
    const safeHref = safeUrlTransform(href || '');
    if (!safeHref) {
      return <span className="underline decoration-dotted">{children}</span>;
    }
    const isExternal = /^https?:\/\//i.test(safeHref);
    return (
      <a
        href={safeHref}
        target={isExternal ? '_blank' : undefined}
        rel={isExternal ? 'noopener noreferrer' : undefined}
        className="text-primary-700 hover:underline font-semibold"
        {...props}
      >
        {children}
      </a>
    );
  },
};

export function MathMarkdown({
  content,
  className = '',
  inline = false,
  mathOnlyDisplay = false,
}: MathMarkdownProps) {
  const prepared = mathOnlyDisplay
    ? ensureLatexDelimited(content, true)
    : normalizeMathMarkdown(content);

  if (inline) {
    return (
      <span className={`rtl inline [&_p]:inline [&_p]:m-0 ${className}`}>
        <ReactMarkdown
          remarkPlugins={[remarkMath, remarkGfm]}
          rehypePlugins={[rehypeKatex]}
          urlTransform={safeUrlTransform}
          components={SAFE_MARKDOWN_COMPONENTS}
        >
          {prepared || ''}
        </ReactMarkdown>
      </span>
    );
  }

  return (
    <div className={`prose prose-slate max-w-none rtl prose-headings:font-cairo ${className}`}>
      <ReactMarkdown
        remarkPlugins={[remarkMath, remarkGfm]}
        rehypePlugins={[rehypeKatex]}
        urlTransform={safeUrlTransform}
        components={SAFE_MARKDOWN_COMPONENTS}
      >
        {prepared || ''}
      </ReactMarkdown>
    </div>
  );
}
