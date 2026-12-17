import React from 'react';

const TYPE_KEYWORDS = new Set([
  'int',
  'void',
  'double',
  'float',
  'bool',
  'char',
  'long',
  'short',
  'unsigned',
  'signed',
  'auto',
  'const',
  'static',
  'constexpr',
  'size_t'
]);

const TOKEN_SOURCE =
  /(\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|#\s*[a-z]+|\b(?:0x[0-9a-fA-F]+|\d+)\b|\b(?:int|void|double|float|bool|char|long|short|unsigned|signed|auto|const|static|constexpr|size_t|return|if|else|for|while|do|switch|case|break|continue|class|struct|public|private|protected|namespace|using|template|typename|concept|requires|noexcept|override|virtual|enum|true|false|nullptr|new|delete|sizeof|std)\b)/g;

function classFor(token: string): string {
  if (token.startsWith('//') || token.startsWith('/*')) return 'text-slate-500 italic';
  if (token.startsWith('"') || token.startsWith("'")) return 'text-emerald-300';
  if (token.startsWith('#')) return 'text-amber-300';
  if (/^\d/.test(token) || token.startsWith('0x')) return 'text-orange-300';
  if (TYPE_KEYWORDS.has(token) || token === 'std') return 'text-sky-300';
  return 'text-violet-300';
}

/** Простая подсветка синтаксиса C++ для примеров в теории и коде Code Reading. */
export function TokenizedCode({ code, dense = false }: { code: string; dense?: boolean }): React.JSX.Element {
  const parts: React.ReactNode[] = [];
  const re = new RegExp(TOKEN_SOURCE.source, 'g');
  let lastIndex = 0;
  let key = 0;
  let match: RegExpExecArray | null;
  while ((match = re.exec(code)) !== null) {
    if (match.index > lastIndex) {
      parts.push(<span key={key++}>{code.slice(lastIndex, match.index)}</span>);
    }
    const token = match[0];
    parts.push(
      <span key={key++} className={classFor(token)}>
        {token}
      </span>
    );
    lastIndex = match.index + token.length;
  }
  if (lastIndex < code.length) {
    parts.push(<span key={key++}>{code.slice(lastIndex)}</span>);
  }
  return (
    <pre
      className={`selectable overflow-x-auto font-mono text-[13px] leading-6 text-slate-200 ${
        dense ? 'p-0' : 'p-4'
      }`}
    >
      <code>{parts}</code>
    </pre>
  );
}