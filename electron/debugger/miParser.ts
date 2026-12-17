// Парсер протокола GDB/MI (Machine Interface).
// Чистый модуль без зависимостей от Electron/Node — покрывается unit-тестами.

export type MiValue = string | MiValue[] | { [key: string]: MiValue };

export interface MiResultRecord {
  kind: 'result';
  token: number | null;
  resultClass: string; // done | running | error | exit | ...
  results: Record<string, MiValue>;
  raw: string;
}

export interface MiAsyncRecord {
  kind: 'async';
  token: number | null;
  asyncType: '*' | '+' | '=' | '^';
  asyncClass: string; // stopped, running, breakpoint-modified, ...
  results: Record<string, MiValue>;
  raw: string;
}

export interface MiStreamRecord {
  kind: 'stream';
  stream: 'console' | 'target' | 'log';
  text: string;
  raw: string;
}

export type MiRecord = MiResultRecord | MiAsyncRecord | MiStreamRecord;

const ANSI_RE = /\u001b(?:[@-Z\\-_]|\[[0-?]*[ -/]*[@-~])/g;

/** Убирает ANSI-последовательности (gdb иногда раскрашивает сообщения даже в MI-режиме). */
export function stripAnsi(text: string): string {
  return text.replace(ANSI_RE, '');
}

/** Экранирует строку как C-строку в двойных кавычках для аргументов MI-команд. */
export function miQuote(value: string): string {
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

/** Рекурсивно вычищает ANSI-последовательности из всех строковых значений записи. */
function stripAnsiValue(value: MiValue): MiValue {
  if (typeof value === 'string') return stripAnsi(value);
  if (Array.isArray(value)) return value.map(stripAnsiValue);
  const out: Record<string, MiValue> = {};
  for (const [key, item] of Object.entries(value)) out[key] = stripAnsiValue(item);
  return out;
}

function stripAnsiRecord(value: Record<string, MiValue>): Record<string, MiValue> {
  const out: Record<string, MiValue> = {};
  for (const [key, item] of Object.entries(value)) out[key] = stripAnsiValue(item);
  return out;
}

/** Декодирует содержимое C-строки MI (внутри кавычек) в обычный текст. */
export function unescapeMiString(raw: string): string {
  let out = '';
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch !== '\\') {
      out += ch;
      continue;
    }
    const next = raw[++i];
    if (next === undefined) break;
    switch (next) {
      case 'n':
        out += '\n';
        break;
      case 't':
        out += '\t';
        break;
      case 'r':
        out += '\r';
        break;
      case 'e':
        out += '\u001b';
        break;
      case 'a':
        out += '\u0007';
        break;
      case 'b':
        out += '\b';
        break;
      case 'f':
        out += '\f';
        break;
      case 'v':
        out += '\v';
        break;
      case '\\':
        out += '\\';
        break;
      case '"':
        out += '"';
        break;
      case "'":
        out += "'";
        break;
      default:
        if (next >= '0' && next <= '7') {
          let octal = next;
          while (octal.length < 3 && raw[i + 1] >= '0' && raw[i + 1] <= '7') {
            octal += raw[++i];
          }
          out += String.fromCharCode(parseInt(octal, 8));
        } else {
          out += next;
        }
    }
  }
  return out;
}

class ValueParser {
  private pos = 0;

  constructor(private readonly text: string) {}

  private skipWs(): void {
    while (this.pos < this.text.length && /\s/.test(this.text[this.pos])) this.pos++;
  }

  private peek(): string {
    return this.text[this.pos] ?? '';
  }

  private parseCString(): string {
    // текущий символ — открывающая кавычка
    this.pos++;
    const start = this.pos;
    let escaped = false;
    while (this.pos < this.text.length) {
      const ch = this.text[this.pos];
      if (escaped) {
        escaped = false;
        this.pos++;
        continue;
      }
      if (ch === '\\') {
        escaped = true;
        this.pos++;
        continue;
      }
      if (ch === '"') break;
      this.pos++;
    }
    const raw = this.text.slice(start, this.pos);
    if (this.peek() === '"') this.pos++;
    return unescapeMiString(raw);
  }

  parseValue(): MiValue {
    this.skipWs();
    const ch = this.peek();
    if (ch === '"') return this.parseCString();
    if (ch === '{') return this.parseTuple();
    if (ch === '[') return this.parseList();
    return this.parseBare();
  }

  private parseBare(): string {
    this.skipWs();
    const start = this.pos;
    while (this.pos < this.text.length && !',}]='.includes(this.text[this.pos])) {
      this.pos++;
    }
    return this.text.slice(start, this.pos).trim();
  }

  parseTuple(): Record<string, MiValue> {
    const result: Record<string, MiValue> = {};
    this.skipWs();
    if (this.peek() !== '{') return result;
    this.pos++;
    for (;;) {
      this.skipWs();
      if (this.peek() === '}' || this.peek() === '') {
        if (this.peek() === '}') this.pos++;
        break;
      }
      const keyStart = this.pos;
      while (this.pos < this.text.length && this.peek() !== '=' && this.peek() !== '}' && this.peek() !== ',') {
        this.pos++;
      }
      const key = this.text.slice(keyStart, this.pos).trim();
      if (this.peek() === '=') {
        this.pos++;
        result[key] = this.parseValue();
      } else if (key) {
        // bare-значение без ключа внутри кортежа (нестандартный случай) — сохраняем как есть
        result[key] = key;
      }
      this.skipWs();
      if (this.peek() === ',') {
        this.pos++;
        continue;
      }
      if (this.peek() === '}') {
        this.pos++;
        break;
      }
      if (this.peek() === '') break;
    }
    return result;
  }

  private parseList(): MiValue[] {
    const items: MiValue[] = [];
    this.skipWs();
    if (this.peek() !== '[') return items;
    this.pos++;
    for (;;) {
      this.skipWs();
      const ch = this.peek();
      if (ch === ']' || ch === '') {
        if (ch === ']') this.pos++;
        break;
      }
      if (ch === '{' || ch === '[' || ch === '"') {
        items.push(this.parseValue());
      } else {
        // Элементы вида `frame={...}` или `bkpt={...}` — имя элемента опускаем.
        const wordStart = this.pos;
        while (this.pos < this.text.length && !'=,[]{}"'.includes(this.text[this.pos])) this.pos++;
        const word = this.text.slice(wordStart, this.pos).trim();
        this.skipWs();
        if (this.peek() === '=') {
          this.pos++;
          items.push(this.parseValue());
        } else if (word.length > 0) {
          items.push(word);
        } else {
          // неожиданный символ — защита от зацикливания
          this.pos++;
        }
      }
      this.skipWs();
      if (this.peek() === ',') {
        this.pos++;
        continue;
      }
      if (this.peek() === ']') {
        this.pos++;
        break;
      }
      if (this.peek() === '') break;
    }
    return items;
  }

  parseResults(): Record<string, MiValue> {
    const result: Record<string, MiValue> = {};
    for (;;) {
      this.skipWs();
      if (this.peek() === '') break;
      const keyStart = this.pos;
      while (this.pos < this.text.length && this.peek() !== '=' && this.peek() !== ',') this.pos++;
      const key = this.text.slice(keyStart, this.pos).trim();
      if (this.peek() !== '=') break;
      this.pos++;
      result[key] = this.parseValue();
      this.skipWs();
      if (this.peek() === ',') {
        this.pos++;
        continue;
      }
      if (this.peek() === '') break;
      // если после значения идёт что-то ещё без запятой — пробуем продолжить как новый ключ
      if (this.pos === keyStart) break;
    }
    return result;
  }
}

function parseResults(text: string): Record<string, MiValue> {
  return new ValueParser(text).parseResults();
}

/** Разбирает одну строку вывода GDB/MI. Возвращает null для prompt'а `(gdb)` и пустых строк. */
export function parseMiLine(line: string): MiRecord | null {
  const raw = stripAnsi(line).replace(/\r$/, '');
  const trimmed = raw.trim();
  if (!trimmed || trimmed === '(gdb)' || trimmed.startsWith('(gdb) ')) return null;

  const streamMatch = trimmed.match(/^([~@&])"(.*)"$/s);
  if (streamMatch) {
    const stream = streamMatch[1] === '~' ? 'console' : streamMatch[1] === '@' ? 'target' : 'log';
    return {
      kind: 'stream',
      stream,
      text: stripAnsi(unescapeMiString(streamMatch[2])),
      raw: trimmed
    };
  }

  const resultMatch = trimmed.match(/^(\d*)\^([a-zA-Z-]+)(?:,(.*))?$/s);
  if (resultMatch) {
    return {
      kind: 'result',
      token: resultMatch[1] ? Number(resultMatch[1]) : null,
      resultClass: resultMatch[2],
      results: resultMatch[3] ? stripAnsiRecord(parseResults(resultMatch[3])) : {},
      raw: trimmed
    };
  }

  const asyncMatch = trimmed.match(/^(\d*)([*+=])([a-zA-Z-]+)(?:,(.*))?$/s);
  if (asyncMatch) {
    return {
      kind: 'async',
      token: asyncMatch[1] ? Number(asyncMatch[1]) : null,
      asyncType: asyncMatch[2] as MiAsyncRecord['asyncType'],
      asyncClass: asyncMatch[3],
      results: asyncMatch[4] ? stripAnsiRecord(parseResults(asyncMatch[4])) : {},
      raw: trimmed
    };
  }

  return null;
}

export function miString(value: MiValue | undefined): string | null {
  return typeof value === 'string' ? value : null;
}

export function miObject(value: MiValue | undefined): Record<string, MiValue> | null {
  return value !== undefined && value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, MiValue>)
    : null;
}

export function miArray(value: MiValue | undefined): MiValue[] | null {
  return Array.isArray(value) ? value : null;
}