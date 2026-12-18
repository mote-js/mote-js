/** Нативные HTML boolean-атрибуты (зеркало в именах пропсов/флагов и в порядке атрибутов шаблона) */
const BOOLEAN_DOM_MIRROR_NAMES: readonly string[] = [
  'async',
  'autofocus',
  'autoplay',
  'checked',
  'controls',
  'defer',
  'disabled',
  'hidden',
  'loop',
  'module',
  'multiple',
  'muted',
  'nomodule',
  'novalidate',
  'open',
  'readonly',
  'required',
  'reversed',
  'selected',
];

const BOOLEAN_DOM_MIRROR_NAME_SET = new Set(BOOLEAN_DOM_MIRROR_NAMES);

const BOOLEAN_DOM_MIRROR_NAMES_PATTERN = BOOLEAN_DOM_MIRROR_NAMES.join('|');

/** Имена с префиксом has* (hasSubmitButton, …) */
const BOOLEAN_HAS_PREFIX_PATTERN = /^has[A-Z]\w*$/u;

/** Имена с префиксом is* (isRequired, …) */
const BOOLEAN_IS_PREFIX_PATTERN = /^is[A-Z]\w*$/u;

/** Причастие уже называет состояние: `disposed`, `flushing`, `written`. */
const BOOLEAN_PARTICIPLE_PATTERN = /^[a-z][\dA-Za-z]*(?:ed|en|ing)$/u;

/**
 * Множественное число — это коллекция, а не условие: `comments` значит «есть комментарии» и читается
 * как список. Такое имя просит `has*`.
 */
const BOOLEAN_PLURAL_PATTERN = /[^s]s$/u;

/**
 * Стативные глаголы в третьем лице: `needsBinding`, `ownsData`, `fitsScope`. Читаются как проверка,
 * а не как команда, поэтому для предиката этого достаточно. Список закрытый — командные формы
 * (`reset`, `check`, `update`) в него намеренно не входят.
 */
const BOOLEAN_PREDICATE_VERB_WORDS: readonly string[] = [
  'accepts',
  'allows',
  'belongs',
  'carries',
  'catches',
  'contains',
  'covers',
  'depends',
  'differs',
  'equals',
  'exceeds',
  'exists',
  'fails',
  'fits',
  'follows',
  'gets',
  'gives',
  'handles',
  'holds',
  'ignores',
  'includes',
  'keeps',
  'lacks',
  'lets',
  'lives',
  'looks',
  'matches',
  'matters',
  'needs',
  'obeys',
  'occurs',
  'owns',
  'passes',
  'permits',
  'points',
  'prefers',
  'reads',
  'reflects',
  'remains',
  'requires',
  'respects',
  'runs',
  'satisfies',
  'sees',
  'serves',
  'shows',
  'skips',
  'stays',
  'suits',
  'supports',
  'takes',
  'throws',
  'tracks',
  'uses',
  'wants',
  'wins',
  'works',
];

const BOOLEAN_PREDICATE_VERB_PATTERN = new RegExp(`^(?:${BOOLEAN_PREDICATE_VERB_WORDS.join('|')})[A-Z]?\\w*$`, 'u');

/** Предлоги, которые ставят имя в состояние, а не в действие: `inClass`, `onScreen`, `underScope`. */
const BOOLEAN_PREPOSITION_WORDS: readonly string[] = [
  'above',
  'after',
  'at',
  'before',
  'below',
  'down',
  'for',
  'in',
  'into',
  'near',
  'of',
  'off',
  'on',
  'over',
  'past',
  'to',
  'under',
  'up',
  'with',
  'without',
];

const BOOLEAN_PREPOSITION_PATTERN = new RegExp(`^(?:${BOOLEAN_PREPOSITION_WORDS.join('|')})[A-Z]\\w*$`, 'u');

/**
 * Глаголы, которые сами делают имя вопросом: `canRead`, `shouldReload`, `doesMatch`. Требовать к ним
 * ещё и связку `is` — значит получить `isAbleToRead`.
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

/**
 * Слова, которые читаются как условие без префикса. Список закрытый и короткий: каждая строка — имя,
 * ради которого правило отказывается требовать `is*`, поэтому дорастить его можно только споря.
 */
const BOOLEAN_STATE_WORDS: readonly string[] = [
  'available',
  'busy',
  'clear',
  'complete',
  'critical',
  'dead',
  'dirty',
  'done',
  'dynamic',
  'empty',
  'equal',
  'fatal',
  'free',
  'full',
  'hot',
  'implicit',
  'inert',
  'inline',
  'known',
  'live',
  'local',
  'literal',
  'native',
  'new',
  'null',
  'old',
  'on',
  'open',
  'outer',
  'own',
  'plain',
  'raw',
  'ready',
  'rich',
  'same',
  'secure',
  'set',
  'short',
  'sole',
  'spent',
  'stale',
  'strict',
  'unique',
  'unused',
  'valid',
  'visible',
  'void',
];

const BOOLEAN_STATE_WORD_SET = new Set(BOOLEAN_STATE_WORDS);

/** Префиксы show* и hide* — императив, не состояние */
const FORBIDDEN_IMPERATIVE_BOOLEAN_PREFIX_PATTERN = /^(?:show|hide)[A-Z]\w*$/u;

/**
 * Проверяет имя boolean-предиката (функция с возвратом boolean).
 *
 * @param name Имя идентификатора.
 * @returns
 */
function isConventionalBooleanCallableName(name: string): boolean {
  if (name.startsWith('_')) {
    return true;
  }

  return (
    BOOLEAN_IS_PREFIX_PATTERN.test(name) ||
    BOOLEAN_HAS_PREFIX_PATTERN.test(name) ||
    BOOLEAN_QUESTION_VERB_PATTERN.test(name) ||
    BOOLEAN_PREDICATE_VERB_PATTERN.test(name)
  );
}

/**
 * Проверяет имя boolean-флага (переменная, параметр, поле класса): is* / has* / зеркало DOM-атрибута /
 * состояние, названное причастием или прилагательным.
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

  if (BOOLEAN_DOM_MIRROR_NAME_SET.has(name)) {
    return true;
  }

  if (BOOLEAN_STATE_WORD_SET.has(name)) {
    return true;
  }

  return (
    BOOLEAN_IS_PREFIX_PATTERN.test(name) ||
    BOOLEAN_HAS_PREFIX_PATTERN.test(name) ||
    BOOLEAN_QUESTION_VERB_PATTERN.test(name) ||
    BOOLEAN_PREPOSITION_PATTERN.test(name) ||
    (!BOOLEAN_PLURAL_PATTERN.test(name) && BOOLEAN_PARTICIPLE_PATTERN.test(name))
  );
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
