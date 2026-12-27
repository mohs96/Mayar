import React from 'react';
import ReactMarkdown from 'react-markdown';
import remarkMath from 'remark-math';
import remarkGfm from 'remark-gfm';
import rehypeKatex from 'rehype-katex';
import { ensureLatexDelimited, normalizeMathMarkdown } from '../../lib/mathFormatting';
import { useLanguageStore } from '../../store/languageStore';

interface MathMarkdownProps {
  content: string;
  className?: string;
  inline?: boolean;
  mathOnlyDisplay?: boolean;
  forceDir?: 'rtl' | 'ltr';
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
  table: ({ children, ...props }: any) => (
    <div className="my-4 w-full overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700">
      <table className="w-full text-start text-sm border-collapse" {...props}>
        {children}
      </table>
    </div>
  ),
  th: ({ children, ...props }: any) => (
    <th
      className="border-b border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 px-3 py-2 font-bold text-slate-800 dark:text-slate-100 whitespace-nowrap"
      {...props}
    >
      {children}
    </th>
  ),
  td: ({ children, ...props }: any) => (
    <td
      className="border-b border-slate-100 dark:border-slate-800 px-3 py-2 text-slate-700 dark:text-slate-200 align-top"
      {...props}
    >
      {children}
    </td>
  ),
};

const INLINE_MARKDOWN_COMPONENTS = {
  ...SAFE_MARKDOWN_COMPONENTS,
  p: ({ children }: any) => <span className="inline">{children}</span>,
};

export function MathMarkdown({
  content,
  className = '',
  inline = false,
  mathOnlyDisplay = false,
  forceDir,
}: MathMarkdownProps) {
  const storeDir = useLanguageStore((s) => s.dir);
  const dir = forceDir ?? storeDir;
  const prepared = mathOnlyDisplay
    ? ensureLatexDelimited(content, true)
    : normalizeMathMarkdown(content);

  if (inline) {
    return (
      <span
        dir={dir}
        className={`${dir} inline miyar-math-inline ${className}`}
      >
        <ReactMarkdown
          remarkPlugins={[remarkMath, remarkGfm]}
          rehypePlugins={[[rehypeKatex, { strict: false, trust: true, throwOnError: false }]]}
          urlTransform={safeUrlTransform}
          components={INLINE_MARKDOWN_COMPONENTS}
        >
          {prepared || ''}
        </ReactMarkdown>
      </span>
    );
  }

  return (
    <div
      dir={dir}
      className={`prose prose-slate dark:prose-invert max-w-none ${dir} prose-headings:font-cairo prose-p:leading-relaxed miyar-math-prose ${className}`}
    >
      <ReactMarkdown
        remarkPlugins={[remarkMath, remarkGfm]}
        rehypePlugins={[[rehypeKatex, { strict: false, trust: true, throwOnError: false }]]}
        urlTransform={safeUrlTransform}
        components={SAFE_MARKDOWN_COMPONENTS}
      >
        {prepared || ''}
      </ReactMarkdown>
    </div>
  );
}
