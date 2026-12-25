/**
 * Булевы атрибуты HTML: присутствие и есть значение. Имя из этого списка легально как имя флага в любой
 * позиции — оно зеркалит атрибут, который читает платформа, а не выдумано автором. Поэтому ключ
 * `m-bind`-объекта и словарь `setAttribute` проходят той же проверкой: разбирать форму директивы не нужно,
 * имя атрибута легально само. Тот же факт держит компилятор в `core/src/template/html-data.ts`
 * (`BOOLEAN_ATTRIBUTES`); таблицы совпадают, и различие одно — здесь есть `module`, расширение самого mote,
 * которого в spec-списке нет. Список кормит и `BOOLEAN_SORT_ATTRIBUTE_PATTERN`, поэтому добавление имени
 * двигает порядок boolean-атрибутов в шаблонах — но не напрямую: порядок читает
 * `code-sort/mote-js-template-order`, а он импортирует паттерн из той копии плагина, которую разрешает его
 * собственная установка (`eslint-plugin-code-sort` 0.5.1 пинит `@mote-js/eslint-plugin` 0.5.0). Значит, в дерево
 * хоста новое имя приходит вместе с перепином сортера, а не с этим релизом.
 */
const BOOLEAN_DOM_MIRROR_NAMES: readonly string[] = [
  'allowfullscreen',
  'async',
  'autofocus',
  'autoplay',
  'checked',
  'controls',
  'default',
  'defer',
  'disabled',
  'formnovalidate',
  'hidden',
  'inert',
  'ismap',
  'itemscope',
  'loop',
  'module',
  'multiple',
  'muted',
  'nomodule',
  'novalidate',
  'open',
  'playsinline',
  'readonly',
  'required',
  'reversed',
  'selected',
];

const BOOLEAN_DOM_MIRROR_NAME_SET = new Set(BOOLEAN_DOM_MIRROR_NAMES);

const BOOLEAN_DOM_MIRROR_NAMES_PATTERN = BOOLEAN_DOM_MIRROR_NAMES.join('|');

/**
 * Глаголы, которые сами делают имя вопросом: `canRead`, `shouldReload`, `doesMatch`. Требовать к ним
 * ещё и связку `is` — значит получить `isAbleToRead`. `is` и `has` стоят здесь же, и этот список — вся
 * лексика предиката: boolean-константа и функция с возвратом boolean называются вопросом либо зеркалят
 * DOM-атрибут. Стативные глаголы (`needsBinding`, `ownsData`, `fits`) и причастия (`disposed`,
 * `inClass`) предикат не именуют: набор назван в конвенции, и правило не вправе быть шире неё.
 */
const BOOLEAN_QUESTION_VERB_WORDS: readonly string[] = [
  'can',
  'could',
  'did',
  'do',
  'does',
  'had',
  'has',
  'have',
  'is',
  'may',
  'must',
  'should',
  'was',
  'were',
  'will',
  'would',
];

const BOOLEAN_QUESTION_VERB_PATTERN = new RegExp(`^(?:${BOOLEAN_QUESTION_VERB_WORDS.join('|')})[A-Z]\\w*$`, 'u');

/** Regex для порядка boolean-атрибутов в шаблоне: HTML boolean + is* / has* пропсы */
const BOOLEAN_SORT_ATTRIBUTE_PATTERN = `(?:${BOOLEAN_DOM_MIRROR_NAMES_PATTERN}|is[A-Z]\\w*|has[A-Z]\\w*)`;

/** Префиксы show* и hide* — императив, не состояние */
const FORBIDDEN_IMPERATIVE_BOOLEAN_PREFIX_PATTERN = /^(?:show|hide)[A-Z]\w*$/u;

/**
 * Проверяет имя boolean-предиката (функция с возвратом boolean): вопросный глагол из
 * `BOOLEAN_QUESTION_VERB_WORDS`.
 *
 * @param name Имя идентификатора.
 * @returns
 */
function isConventionalBooleanCallableName(name: string): boolean {
  if (name.startsWith('_')) {
    return true;
  }

  return BOOLEAN_QUESTION_VERB_PATTERN.test(name);
}

/**
 * Проверяет имя boolean-флага (переменная, параметр, поле класса): зеркало DOM-атрибута либо вопросный
 * глагол из `BOOLEAN_QUESTION_VERB_WORDS`.
 *
 * @param name Имя идентификатора.
 * @returns
 */
function isConventionalBooleanFlagName(name: string): boolean {
  if (name.startsWith('_')) {
    return true;
  }

  if (FORBIDDEN_IMPERATIVE_BOOLEAN_PREFIX_PATTERN.test(name)) {
    return false;
  }

  return BOOLEAN_DOM_MIRROR_NAME_SET.has(name) || BOOLEAN_QUESTION_VERB_PATTERN.test(name);
}

/**
 * Имя поля type/interface остаётся именем API, а не имени переменной: платформенные опции сами пишутся
 * голыми существительными (`{ once, capture, passive }`), и зеркалить словарь HTML/History здесь
 * важнее, чем префикс. Запрет остаётся только у императива.
 */
function isConventionallyNamedBooleanMember(name: string): boolean {
  return !FORBIDDEN_IMPERATIVE_BOOLEAN_PREFIX_PATTERN.test(name);
}

export {
  BOOLEAN_SORT_ATTRIBUTE_PATTERN,
  isConventionalBooleanCallableName,
  isConventionalBooleanFlagName,
  isConventionallyNamedBooleanMember,
};
