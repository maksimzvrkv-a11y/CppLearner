import type { DiagnosisExplanation, Diagnostic } from '@shared/domain';

interface Rule {
  pattern: RegExp;
  build: (message: string) => Omit<DiagnosisExplanation, 'headline'> & { headline?: string };
}

const extractQuoted = (message: string): string | null => {
  const m = message.match(/[`'‘]([^`'’]+)['’`]/);
  return m ? m[1] : null;
};

const RULES: Rule[] = [
  {
    pattern: /was not declared in this scope|is not a member of ['\u2018]?std|use of undeclared identifier/,
    build: (m) => {
      const name = extractQuoted(m) ?? 'имя';
      return {
        headline: `Имя «${name.trim().slice(0, 48)}» не найдено в этой части программы`,
        detail: 'Компилятор не знает это имя в момент использования. Чаще всего это опечатка, переменная ещё не объявлена, или не подключён нужный заголовок.',
        hint: 'Проверьте написание имени; убедитесь, что переменная объявлена выше по коду; для `std::cout`/`std::cin` нужен `#include <iostream>`.',
        rule: 'SF.1: подключайте только нужные заголовки · P.1: выражайте намерение прямо в коде'
      };
    }
  },
  {
    pattern: /expected ['\u2018];['\u2019] before|expected ['\u2018];['\u2019]|expected at end of member declaration/,
    build: () => ({
      headline: 'Пропущена точка с запятой (;)',
      detail: 'В конце оператора (обычно после объявления переменной или выражения) должна стоять `;`.',
      hint: 'Поставьте `;` в конце строки, на которую указывает компилятор, или на строку выше.'
    })
  },
  {
    pattern: /expected ['\u2018\u2019\u201c]?\}['\u2019\u201d]?\s*(at end of input|before end|before)/,
    build: () => ({
      headline: 'Пропущена закрывающая фигурная скобка (})',
      detail: 'У одной из открывающих `{` нет парной закрывающей `}` — тело блока не завершено.',
      hint: 'Проверьте баланс фигурных скобок; добавьте недостающую `}` в конце блока.'
    })
  },
  {
    pattern: /expected declaration before ['\u2018\}['\u2019] token/,
    build: () => ({
      headline: 'Лишняя или лишняя скобка в конце',
      detail: 'Компилятор встретил `}` там, где ожидал продолжение кода — возможно, лишняя `}` или пропущена `;`.',
      hint: 'Проверьте, нет ли лишней закрывающей скобки или пропущенной точки с запятой.'
    })
  },
  {
    pattern: /no match for ['\u2018]operator<<|no match for ['\u2018]operator>>|no operator "<<" matches|no operator ">>" matches/,
    build: () => ({
      headline: 'Неправильный оператор для работы с потоком',
      detail: 'Компилятор не находит подходящий оператор. Скорее всего перепутаны `<<` и `>>`.',
      hint: 'Вывод: `std::cout << значение;`. Ввод: `std::cin >> переменная;`.',
      rule: 'ES.23: предпочитайте ясный синтаксис'
    })
  },
  {
    pattern: /['\u2018]main['\u2019] must return ['\u2018]int['\u2019]/,
    build: () => ({
      headline: 'Функция main должна возвращать int',
      detail: 'Точка входа программы обязана иметь вид `int main()`, иначе программа не начнёт выполняться.',
      hint: 'Замените тип функции main на `int main()`.'
    })
  },
  {
    pattern: /redefinition of ['\u2018]int main|multiple definition of ['\u2018]?main/,
    build: () => ({
      headline: 'Функция main определена несколько раз',
      detail: 'В программе две функции `main`, а точка входа должна быть одна.',
      hint: 'Удалите второе определение `int main() { ... }`.'
    })
  },
  {
    pattern: /redeclaration of ['\u2018]([^'\u2019]+)['\u2019]|conflicting declaration/,
    build: () => ({
      headline: 'Переменная объявлена повторно',
      detail: 'В одной области видимости переменная с таким именем уже объявлена.',
      hint: 'Используйте новое имя или уберите второе объявление.'
    })
  },
  {
    pattern: /narrowing conversion of|narrowing conversion from/,
    build: () => ({
      headline: 'Сужение типа при инициализации списком ({})',
      detail: 'Фигурная инициализация запрещает потерю данных, поэтому `int x { 3.5 };` — ошибка.',
      hint: 'Используйте целое значение либо совместимый тип. Это защита, а не ограничение.',
      rule: 'ES.23: предпочитайте `{}`-инициализацию · ES.22: не жертвуйте типизацией'
    })
  },
  {
    pattern: /division by zero/,
    build: () => ({
      headline: 'Деление на ноль',
      detail: 'Компилятор видит деление на ноль, которое в арифметике целых чисел не определено.',
      hint: 'Проверьте выражение с операторами `/` или `%` — делитель не должен быть нулём.'
    })
  },
  {
    pattern: /uninitialized|maybe-uninitialized/,
    build: () => ({
      headline: 'Чтение неинициализированной переменной',
      detail: 'Переменная не получила значения до использования — это неопределённое поведение.',
      hint: 'Всегда инициализируйте переменную при создании, например `int x { 0 };`.',
      rule: 'ES.20: всегда инициализируйте объект'
    })
  },
  {
    pattern: /undefined reference to|multiple definition of/,
    build: (m) => {
      const match = m.match(/(?:undefined reference to|multiple definition of)\s+(.+)$/);
      const symbol = (match?.[1] ?? extractQuoted(m) ?? 'символ').trim();
      const isMultiple = /multiple definition of/.test(m);
      return {
        headline: isMultiple
          ? `Ошибка линковки: повторное определение «${symbol.slice(0, 48)}»`
          : `Ошибка линковки: не найдено определение «${symbol.slice(0, 48)}»`,
        detail: isMultiple
          ? 'Одно и то же имя определено в программе несколько раз — линкер не знает, какое определение выбрать.'
          : 'Программа ссылается на имя, у которого нет определения на этапе сборки исполняемого файла.',
        hint: isMultiple
          ? 'Оставьте ровно одно определение функции или переменной.'
          : 'Если не хватает `main` — проверьте, что функция `int main()` есть. Иначе добавьте определение функции.'
      };
    }
  },
  {
    pattern: /ld returned \d+ exit status|collect2/,
    build: () => ({
      headline: 'Ошибка на этапе линковки',
      detail: 'Линкер не смог собрать исполняемый файл — причины в сообщениях выше.',
      hint: 'Посмотрите диагностики выше с текстом "undefined reference to" — там указан недостающий символ.'
    })
  },
  {
    pattern: /invalid operands of types|invalid operands to binary expression/,
    build: () => ({
      headline: 'Несовместимые типы операндов',
      detail: 'К операндам применяется операция, которая не определена для их типов.',
      hint: 'Проверьте, что у обоих операндов ожидаемый тип (например, целые числа).'
    })
  },
  {
    pattern: /missing terminating ["'] character/,
    build: () => ({
      headline: 'Незакрытая текстовая строка',
      detail: 'Строковый литерал не закрыт кавычкой.',
      hint: 'Добавьте закрывающую `"` в конец строки.'
    })
  },
  {
    pattern: /empty character constant/,
    build: () => ({
      headline: 'Пустой символьный литерал',
      detail: 'Внутри одинарных кавычек пусто: `\'\'`.',
      hint: 'Внутри должно быть ровно один символ, например `\'\n\'`.'
    })
  },
  {
    pattern: /stray ['\u2018]\\?\d+['\u2019] in program|stray ['\u2018]\\['\u2019] in program/,
    build: () => ({
      headline: 'Недопустимый символ в коде',
      detail: 'Встречен символ, которого не должно быть в C++ (например, «ёлочки» кавычек или кириллические символы вне строк).',
      hint: 'Используйте только английские кавычки `"` и символы ASCII для кода.'
    })
  },
  {
    pattern: /unused variable|unused-but-set-variable|\bis unused\b|\[\-Wunused/,
    build: (m) => {
      const name = extractQuoted(m) ?? 'переменная';
      return {
        headline: `Неиспользуемая переменная «${name.trim().slice(0, 40)}»`,
        detail: 'Переменная объявлена, но нигде не используется — скорее всего опечатка или лишний код.',
        hint: 'Проверьте имя и используйте переменную либо удалите её.',
        rule: 'ES.5: не оставляйте мёртвый код'
      };
    }
  },
  {
    pattern: /control reaches end of non-void function/,
    build: () => ({
      headline: 'Функция не возвращает значение',
      detail: 'Функция объявлена как возвращающая значение, но до конца не встречено `return`.',
      hint: 'Добавьте `return` со значением перед концом функции.'
    })
  }
];

/** Пытается «перевести» типовую ошибку компилятора простым языком. */
export function translateDiagnostic(diagnostic: Diagnostic): DiagnosisExplanation | undefined {
  if (diagnostic.severity === 'note') return undefined;
  const message = diagnostic.message;
  for (const rule of RULES) {
    if (rule.pattern.test(message)) {
      const data = rule.build(message);
      return {
        headline: data.headline ?? '',
        detail: data.detail,
        hint: data.hint,
        rule: data.rule
      };
    }
  }
  return undefined;
}