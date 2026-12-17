// Минимальный парсер Markdown для облачка компаньона (без внешних зависимостей).
// Поддерживает: абзацы с переносами строк, заголовки (#), списки (-, *, •, 1.),
// ограждённые блоки кода (```), инлайн-код (`), **жирный** и *курсив*.
// Чистые функции без React — покрываются unit-тестами.

export type InlineToken =
  | { type: 'text'; value: string }
  | { type: 'code'; value: string }
  | { type: 'bold'; children: InlineToken[] }
  | { type: 'italic'; children: InlineToken[] };

export type MarkdownBlock =
  | { type: 'code'; language: string; code: string }
  | { type: 'heading'; level: number; text: string }
  | { type: 'list'; ordered: boolean; items: string[] }
  | { type: 'paragraph'; text: string };

export function parseInline(source: string): InlineToken[] {
  const tokens: InlineToken[] = [];
  let text = '';
  const flushText = (): void => {
    if (text.length > 0) {
      tokens.push({ type: 'text', value: text });
      text = '';
    }
  };

  let i = 0;
  while (i < source.length) {
    const ch = source[i];
    if (ch === '`') {
      const end = source.indexOf('`', i + 1);
      if (end > i + 1) {
        flushText();
        tokens.push({ type: 'code', value: source.slice(i + 1, end) });
        i = end + 1;
        continue;
      }
      text += ch;
      i++;
      continue;
    }

    if (ch === '*') {
      const isDouble = source[i + 1] === '*';
      const marker = isDouble ? '**' : '*';
      const close = source.indexOf(marker, i + marker.length);
      if (close > i + marker.length) {
        const inner = source.slice(i + marker.length, close);
        if (isDouble) {
          if (inner.trim().length > 0) {
            flushText();
            tokens.push({ type: 'bold', children: parseInline(inner) });
            i = close + 2;
            continue;
          }
        } else if (inner.trim().length > 0 && !/^\s|\s$/.test(inner) && source[close + 1] !== '*') {
          flushText();
          tokens.push({ type: 'italic', children: parseInline(inner) });
          i = close + 1;
          continue;
        }
      }
      text += ch;
      i++;
      continue;
    }

    text += ch;
    i++;
  }

  flushText();
  return tokens;
}

export function parseMarkdown(source: string): MarkdownBlock[] {
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const blocks: MarkdownBlock[] = [];
  let paragraph: string[] = [];

  const flushParagraph = (): void => {
    if (paragraph.length > 0) {
      blocks.push({ type: 'paragraph', text: paragraph.join('\n') });
      paragraph = [];
    }
  };

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];

    const fence = /^\s*```(.*)$/.exec(line);
    if (fence) {
      flushParagraph();
      const language = (fence[1] ?? '').trim().split(/\s+/)[0] ?? '';
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      blocks.push({ type: 'code', language, code: codeLines.join('\n') });
      continue;
    }

    if (/^\s*$/.test(line)) {
      flushParagraph();
      i++;
      continue;
    }

    const heading = /^\s{0,3}(#{1,6})\s+(.+?)\s*$/.exec(line);
    if (heading) {
      flushParagraph();
      blocks.push({
        type: 'heading',
        level: (heading[1] ?? '#').length,
        text: heading[2] ?? ''
      });
      i++;
      continue;
    }

    const unordered = /^\s*[-*•]\s+(.+)$/.exec(line);
    const ordered = /^\s*\d+[.)]\s+(.+)$/.exec(line);
    if (unordered || ordered) {
      flushParagraph();
      const isOrdered = Boolean(ordered);
      const items: string[] = [];
      while (i < lines.length) {
        const match = isOrdered
          ? /^\s*\d+[.)]\s+(.+)$/.exec(lines[i])
          : /^\s*[-*•]\s+(.+)$/.exec(lines[i]);
        if (!match) break;
        items.push(match[1] ?? '');
        i++;
      }
      blocks.push({ type: 'list', ordered: isOrdered, items });
      continue;
    }

    paragraph.push(line);
    i++;
  }

  flushParagraph();
  return blocks;
}

export function markdownToPlainText(source: string): string {
  const blocks = parseMarkdown(source);
  const inlinePlain = (tokens: InlineToken[]): string =>
    tokens
      .map((token) => {
        if (token.type === 'text') return token.value;
        if (token.type === 'code') return token.value;
        return inlinePlain(token.children);
      })
      .join('');

  return blocks
    .map((block) => {
      if (block.type === 'code') return block.code;
      if (block.type === 'heading') return inlinePlain(parseInline(block.text));
      if (block.type === 'list') return block.items.map((item) => inlinePlain(parseInline(item))).join('\n');
      return inlinePlain(parseInline(block.text));
    })
    .join('\n');
}
