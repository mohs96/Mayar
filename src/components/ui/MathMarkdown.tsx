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

function MdThead({ children, ...props }: any) {
  return <thead {...props}>{children}</thead>;
}
function MdTbody({ children, ...props }: any) {
  return <tbody {...props}>{children}</tbody>;
}
function MdTr({ children, ...props }: any) {
  return <tr {...props}>{children}</tr>;
}
function MdTh({ children, ...props }: any) {
  return (
    <th
      className="border-b border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 px-3 py-2 font-bold text-slate-800 dark:text-slate-100 whitespace-nowrap text-start"
      {...props}
    >
      {children}
    </th>
  );
}
function MdTd({ children, ...props }: any) {
  return (
    <td
      className="border-b border-slate-100 dark:border-slate-800 px-3 py-2 text-slate-700 dark:text-slate-200 align-top break-words"
      {...props}
    >
      {children}
    </td>
  );
}

function isPart(el: unknown, targetType: any, tagName: string): el is React.ReactElement<any> {
  if (!React.isValidElement(el)) return false;
  return el.type === targetType || el.type === tagName;
}

function extractResponsiveRows(children: React.ReactNode): {
  headers: React.ReactNode[];
  rows: React.ReactNode[][];
} {
  const headers: React.ReactNode[] = [];
  const rows: React.ReactNode[][] = [];

  React.Children.forEach(children, (section) => {
    if (isPart(section, MdThead, 'thead')) {
      React.Children.forEach((section.props as any)?.children, (tr: unknown) => {
        if (isPart(tr, MdTr, 'tr')) {
          React.Children.forEach((tr.props as any)?.children, (cell: unknown) => {
            if (isPart(cell, MdTh, 'th') || isPart(cell, MdTd, 'td')) {
              headers.push((cell.props as any)?.children);
            }
          });
        }
      });
    } else if (isPart(section, MdTbody, 'tbody')) {
      React.Children.forEach((section.props as any)?.children, (tr: unknown) => {
        if (isPart(tr, MdTr, 'tr')) {
          const rowCells: React.ReactNode[] = [];
          React.Children.forEach((tr.props as any)?.children, (cell: unknown) => {
            if (isPart(cell, MdTd, 'td') || isPart(cell, MdTh, 'th')) {
              rowCells.push((cell.props as any)?.children);
            }
          });
          if (rowCells.length > 0) rows.push(rowCells);
        }
      });
    }
  });

  return { headers, rows };
}

function ResponsiveMarkdownTable({ children, ...props }: any) {
  const { headers, rows } = extractResponsiveRows(children);

  return (
    <div className="my-4 w-full max-w-full min-w-0">
      {/* Mobile stacked RTL card layout (<md) */}
      {rows.length > 0 && (
        <div className="md:hidden space-y-2.5 not-prose">
          {rows.map((cells, rowIdx) => (
            <div
              key={rowIdx}
              className="rounded-xl border border-[#E4DEF3] dark:border-slate-700 bg-white dark:bg-slate-900/70 p-3.5 shadow-[0_2px_10px_-6px_rgba(77,60,130,0.14)] space-y-2.5 min-w-0"
            >
              {cells.map((cellContent, colIdx) => {
                const label = headers[colIdx];
                return (
                  <div
                    key={colIdx}
                    className={`min-w-0 ${colIdx > 0 ? 'pt-2 border-t border-[#F2EEF9] dark:border-slate-800' : ''}`}
                  >
                    {label ? (
                      <div className="text-[11px] font-bold text-[#4D3C82] dark:text-primary-300 mb-0.5 break-words">
                        {label}
                      </div>
                    ) : null}
                    <div className="text-sm text-slate-800 dark:text-slate-100 leading-relaxed min-w-0 break-words overflow-x-auto">
                      {cellContent}
                    </div>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      )}

      {/* Desktop / Tablet horizontal-scroll table (md+) */}
      <div
        className={`${rows.length > 0 ? 'hidden md:block' : 'block'} w-full max-w-full overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700`}
      >
        <table className="w-full text-start text-sm border-collapse" {...props}>
          {children}
        </table>
      </div>
    </div>
  );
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
  table: ResponsiveMarkdownTable,
  thead: MdThead,
  tbody: MdTbody,
  tr: MdTr,
  th: MdTh,
  td: MdTd,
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
