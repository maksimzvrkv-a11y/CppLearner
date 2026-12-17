import type { Concept } from './lesson.schema';

/**
 * Убирает комментарии, строковые и символьные литералы, чтобы служебные слова
 * внутри текста («class» в строке) не давали ложных срабатываний проверки.
 */
export function stripCommentsAndLiterals(code: string): string {
  let out = '';
  let i = 0;
  while (i < code.length) {
    const ch = code[i];
    const next = code[i + 1];

    if (ch === '/' && next === '/') {
      while (i < code.length && code[i] !== '\n') i++;
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < code.length && !(code[i] === '*' && code[i + 1] === '/')) i++;
      i += 2;
      out += ' ';
      continue;
    }
    if (ch === '"' || ch === "'") {
      const quote = ch;
      i++;
      while (i < code.length) {
        if (code[i] === '\\') {
          i += 2;
          continue;
        }
        if (code[i] === quote) {
          i++;
          break;
        }
        i++;
      }
      out += quote + quote;
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

export interface IncludeInfo {
  system: string[];
  local: string[];
}

/** Извлекает директивы #include из исходника. */
export function extractIncludes(code: string): IncludeInfo {
  const system: string[] = [];
  const local: string[] = [];
  for (const line of code.split(/\r?\n/)) {
    const sys = line.match(/^\s*#\s*include\s*<([^>]+)>/);
    if (sys) system.push(sys[1].trim());
    const loc = line.match(/^\s*#\s*include\s*"([^"]+)"/);
    if (loc) local.push(loc[1].trim());
  }
  return { system, local };
}

export interface ForwardRefResult {
  violations: string[];
  includes: string[];
}

/**
 * Проверяет исходник на использование конструкций и заголовков, которые
 * ещё не вводились (не входят в allowedIds). Используется только при
 * валидации контента и в тестах; в UI результаты не показываются.
 */
export function checkForwardReferences(
  code: string,
  concepts: Concept[],
  allowedIds: Set<string>,
  forbiddenTokens: string[] = [],
  allowedLocalHeaders: string[] = []
): ForwardRefResult {
  const violations: string[] = [];
  const { system, local } = extractIncludes(code);

  for (const name of system) {
    const id = `header:${name}`;
    const concept = concepts.find((c) => c.id === id);
    if (!concept) {
      violations.push(`заголовок <${name}> не описан в каталоге концептов (concepts.json)`);
    } else if (!allowedIds.has(id)) {
      violations.push(
        `заголовок <${name}> ещё не изучен (вводится в уроке ${concept.introducedIn ?? '— (не входит в пилот)'})`
      );
    }
  }
  for (const name of local) {
    // Локальные заголовки допускаются только если входят в файлы текущего проекта
    // (многофайловая сборка изучена, начиная с урока проекта Модуля 1).
    if (allowedLocalHeaders.includes(name)) continue;
    violations.push(`локальный заголовок "${name}" не входит в файлы текущего проекта`);
  }

  const sanitized = stripCommentsAndLiterals(code);
  for (const concept of concepts) {
    if (concept.kind !== 'regex') continue;
    if (allowedIds.has(concept.id)) continue;
    let re: RegExp;
    try {
      re = new RegExp(concept.pattern, 'm');
    } catch {
      violations.push(`у концепта ${concept.id} некорректное регулярное выражение`);
      continue;
    }
    if (re.test(sanitized)) {
      violations.push(
        `используется ещё не изученная конструкция: «${concept.title}» [${concept.id}] (вводится в уроке ${concept.introducedIn ?? '— (не входит в пилот)'})`
      );
    }
  }

  for (const token of forbiddenTokens) {
    if (token.length > 0 && sanitized.includes(token)) {
      violations.push(`используется запрещённый на этом этапе фрагмент: ${token}`);
    }
  }

  return { violations, includes: system };
}