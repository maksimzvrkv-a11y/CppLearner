import React from 'react';
import { cn } from '../../lib/cn';
import { parseInline, parseMarkdown, type InlineToken } from '../../lib/companionMarkdown';

function renderInline(tokens: InlineToken[]): React.ReactNode[] {
  return tokens.map((token, index) => {
    if (token.type === 'text') {
      return <React.Fragment key={index}>{token.value}</React.Fragment>;
    }
    if (token.type === 'code') {
      return (
        <code key={index} className="rounded bg-surface-2 px-1 py-0.5 font-mono text-[11px] text-fg">
          {token.value}
        </code>
      );
    }
    if (token.type === 'bold') {
      return (
        <strong key={index} className="font-semibold text-fg">
          {renderInline(token.children)}
        </strong>
      );
    }
    return (
      <em key={index} className="italic">
        {renderInline(token.children)}
      </em>
    );
  });
}

/** Базовый рендер Markdown внутри облачка: абзацы, списки, заголовки, инлайн-код и блоки ```. */
export function CompanionMarkdown({ text }: { text: string }): React.JSX.Element {
  const blocks = parseMarkdown(text);
  return (
    <>
      {blocks.map((block, index) => {
        if (block.type === 'code') {
          return (
            <pre
              key={index}
              data-testid="companion-code-block"
              data-language={block.language.length > 0 ? block.language : undefined}
              className="my-1.5 overflow-x-auto rounded-lg border border-border/60 bg-surface-2/80 p-2 font-mono text-[11px] leading-snug text-fg/90 first:mt-0 last:mb-0"
            >
              <code>{block.code}</code>
            </pre>
          );
        }
        if (block.type === 'heading') {
          return (
            <div
              key={index}
              className={cn(
                'mb-1 mt-1.5 font-semibold text-fg first:mt-0',
                block.level <= 1 ? 'text-sm' : 'text-xs'
              )}
            >
              {renderInline(parseInline(block.text))}
            </div>
          );
        }
        if (block.type === 'list') {
          const Tag = block.ordered ? 'ol' : 'ul';
          return (
            <Tag
              key={index}
              className={cn('my-1 space-y-0.5 pl-4 first:mt-0 last:mb-0', block.ordered ? 'list-decimal' : 'list-disc')}
            >
              {block.items.map((item, itemIndex) => (
                <li key={itemIndex} className="whitespace-pre-wrap break-words">
                  {renderInline(parseInline(item))}
                </li>
              ))}
            </Tag>
          );
        }
        return (
          <p key={index} className="mb-1.5 whitespace-pre-wrap break-words first:mt-0 last:mb-0">
            {renderInline(parseInline(block.text))}
          </p>
        );
      })}
    </>
  );
}
