import path from 'node:path';
import stylelint from 'stylelint';

import { getMessages } from './lint-messages/get-messages.js';
import { resolveMessagesLocale } from './lint-messages/resolve-messages-locale.js';

/**
 * @typedef {import('postcss').Comment} PostcssComment
 * @typedef {import('postcss').Declaration} PostcssDeclaration
 * @typedef {import('postcss').Root} PostcssRoot
 * @typedef {import('postcss').Rule} PostcssRule
 * @typedef {import('stylelint').PostcssResult} StylelintResult
 * @typedef {import('./lint-messages/en.js').StylelintMessages} StylelintMessages
 */
/**
 * @typedef {Object} BlockCoverage
 * @property {string} blockClassName Слаг блока.
 * @property {Set<string>} documentedNames Задокументированные имена.
 * @property {Set<string>} usedNames Использованные имена.
 */
/**
 * @typedef {Object} CsspropGroups Именованные группы регулярки `@cssprop`.
 * @property {string} [description] Описание со значением по умолчанию.
 * @property {string} [variableName] Имя CSS-переменной.
 */
/**
 * @typedef {Object} ParsedCsspropComment
 * @property {string[]} problems Сообщения о структурных нарушениях записей.
 * @property {Set<string>} variableNames Задокументированные имена переменных.
 */
/**
 * @typedef {Object} BlockAnchor
 * @property {PostcssComment | null} commentNode Cssdoc-блок непосредственно над селектором блока либо `null`.
 * @property {PostcssRule} ruleNode Базовое правило блока.
 */
/** Классовые селекторы внутри строки селектора правила */
const CLASS_SELECTOR = /\.([a-zA-Z][a-zA-Z0-9_-]*)/g;

/** Имя папки компонентов, от которого считается слаг модуля */
const COMPONENTS_DIR_NAME = 'components';

/** Корневой слаг блока `.content` в `content.css` */
const CONTENT_BLOCK_ROOT = 'content';

/** Корневые слаги WYSIWYG-хелперов внутри `.content` (TinyMCE class picker) */
const CONTENT_HELPER_CLASS_ROOTS = ['small'];

/** Путь `content.css` относительно корня репозитория */
const CONTENT_STYLES_PATH_SUFFIX = 'src/platform/styles/content.css';

/** Строка записи `@cssprop` с опциональным типом и обязательным именем переменной */
const CSSPROP_ENTRY =
  /^@cssprop(?:\s+\{<(?<typeToken>[a-z][a-z0-9]*(?:-[a-z0-9]+)*)>\})?\s+(?<variableName>--[a-zA-Z0-9]+(?:-[a-zA-Z0-9]+)*)(?:\s+—\s*(?<description>\S.*))?$/;

/** Вложенный селектор `&[attr]` внутри `:global(...)` */
const NESTED_GLOBAL_ATTRIBUTE_SELECTOR = /^&\[/;

/** Путь `normalize.css` относительно корня репозитория */
const NORMALIZE_STYLES_PATH_SUFFIX = 'src/platform/styles/normalize.css';

/**
 * Числовые `px`-длины, которые правило считает допустимыми вне rem.
 *
 * - `1` — hairline-граница: device-pixel, не масштабируется с типографикой, `0.0625rem` даёт разрыв на произвольных base;
 * - `999` — pill-radius: визуально «скруглить до предела», rem здесь не нужен.
 */
const PX_ALLOWED_LENGTHS = new Set(['1', '999']);

/** Числовые значения в `px` внутри деклараций */
const PX_UNIT = /\b(\d*\.?\d+)px\b/gi;

/** Имена правил плагина */
const RULE_BLOCK_MATCHES_COMPONENT = 'mote-css/block-matches-component';

const RULE_BLOCK_VARS_CSSDOC = 'mote-css/block-vars-cssdoc';

const RULE_NO_BLOCK_AS_ELEMENT = 'mote-css/no-block-as-element';

const RULE_NO_BLOCK_VAR_DECLARATIONS = 'mote-css/no-block-var-declarations';

const RULE_NO_FOREIGN_BLOCK_SELECTORS = 'mote-css/no-foreign-block-selectors';

const RULE_NO_NESTED_GLOBAL_ATTRIBUTE_SELECTORS = 'mote-css/no-nested-global-attribute-selectors';

const RULE_NO_PX_UNITS = 'mote-css/no-px-units';

/** Хвост описания со значением по умолчанию в квадратных скобках */
const TRAILING_FALLBACK = /^(?<text>.*\S)\s+\[(?<fallback>[^[\]]*)\]$/;

/** Ссылки `var(--name)` в значении декларации */
const VAR_REFERENCE = /\bvar\(\s*(--[a-zA-Z0-9]+(?:-[a-zA-Z0-9]+)*)/g;

/** Корневые слаги vendor UI — недоступны в platform-компонентах */
const VENDOR_BLOCK_ROOTS = ['tox'];

/** Путь vendor-стилей относительно корня репозитория */
const VENDOR_STYLES_PATH_SEGMENT = 'vendors/src/';

/** @type {import('stylelint').Rule} */
const blockMatchesComponentRule = Object.assign(ruleBlockMatchesComponent, {
  messages: {},
  ruleName: RULE_BLOCK_MATCHES_COMPONENT,
});

/** @type {import('stylelint').Rule} */
const blockVarsCssdocRule = Object.assign(ruleBlockVarsCssdoc, {
  messages: {},
  ruleName: RULE_BLOCK_VARS_CSSDOC,
});

/** @type {import('stylelint').Rule} */
const noBlockAsElementRule = Object.assign(ruleNoBlockAsElement, {
  messages: {},
  ruleName: RULE_NO_BLOCK_AS_ELEMENT,
});

/** @type {import('stylelint').Rule} */
const noBlockVarDeclarationsRule = Object.assign(ruleNoBlockVarDeclarations, {
  messages: {},
  ruleName: RULE_NO_BLOCK_VAR_DECLARATIONS,
});

/** @type {import('stylelint').Rule} */
const noForeignBlockSelectorsRule = Object.assign(ruleNoForeignBlockSelectors, {
  messages: {},
  ruleName: RULE_NO_FOREIGN_BLOCK_SELECTORS,
});

/** @type {import('stylelint').Rule} */
const noNestedGlobalAttributeSelectorsRule = Object.assign(ruleNoNestedGlobalAttributeSelectors, {
  messages: {},
  ruleName: RULE_NO_NESTED_GLOBAL_ATTRIBUTE_SELECTORS,
});

/** @type {import('stylelint').Rule} */
const noPxUnitsRule = Object.assign(ruleNoPxUnits, {
  messages: {},
  ruleName: RULE_NO_PX_UNITS,
});

/**
 * Плагин правил Stylelint платформы.
 *
 * @type {import('stylelint').Plugin[]}
 */
const moteCssStylelintPlugins = [
  { rule: blockMatchesComponentRule, ruleName: RULE_BLOCK_MATCHES_COMPONENT },
  { rule: blockVarsCssdocRule, ruleName: RULE_BLOCK_VARS_CSSDOC },
  { rule: noBlockAsElementRule, ruleName: RULE_NO_BLOCK_AS_ELEMENT },
  { rule: noBlockVarDeclarationsRule, ruleName: RULE_NO_BLOCK_VAR_DECLARATIONS },
  { rule: noForeignBlockSelectorsRule, ruleName: RULE_NO_FOREIGN_BLOCK_SELECTORS },
  { rule: noNestedGlobalAttributeSelectorsRule, ruleName: RULE_NO_NESTED_GLOBAL_ATTRIBUTE_SELECTORS },
  { rule: noPxUnitsRule, ruleName: RULE_NO_PX_UNITS },
];

/**
 * Классифицирует нарушение границы platform/vendor для корневого слага блока.
 *
 * @param {string} blockRoot Корневой слаг класса.
 * @param {Set<string>} ownedRoots Корневые слаги блоков файла.
 * @param {boolean} isVendorFile Vendor-стили (`vendors/src/**`).
 * @param {string} filePath Путь к файлу стилей.
 * @returns {'foreign' | 'platform-in-vendor' | 'vendor-in-platform' | null} Тип нарушения либо `null`.
 */
function classifyClassRootViolation(blockRoot, ownedRoots, isVendorFile, filePath) {
  if (isVendorFile) {
    if (isVendorBlockRoot(blockRoot) || isAllowedPlatformClassRoot(blockRoot, ownedRoots)) {
      return null;
    }

    return 'platform-in-vendor';
  }

  if (isVendorBlockRoot(blockRoot)) {
    return 'vendor-in-platform';
  }

  if (isAllowedPlatformClassRoot(blockRoot, ownedRoots)) {
    return null;
  }

  if (isContentStyleFile(filePath) && ownedRoots.has(CONTENT_BLOCK_ROOT) && isContentHelperClassRoot(blockRoot)) {
    return null;
  }

  return 'foreign';
}

/**
 * Разбирает cssdoc-блок над селектором блока и докладывает структурные нарушения записей.
 *
 * @param {PostcssComment} commentNode Cssdoc-блок.
 * @param {StylelintResult} result Результат линтирования.
 * @param {StylelintMessages} messages Тексты сообщений выбранной локали.
 * @returns {Set<string>} Задокументированные имена переменных.
 */
function collectDocumentedNames(commentNode, result, messages) {
  const parsed = parseCsspropComment(commentNode.text, messages);

  for (const problem of parsed.problems) {
    reportProblem(commentNode, problem, result, RULE_BLOCK_VARS_CSSDOC);
  }

  return parsed.variableNames;
}

/**
 * Собирает корневые слаги блоков, объявленных в селекторах файла.
 *
 * @param {PostcssRoot} root Корень стилей.
 * @returns {Set<string>} Корневые слаги блоков файла.
 */
function collectOwnedBlockRoots(root) {
  /** @type {Set<string>} */
  const ownedRoots = new Set();
  /** @type {string[][]} */
  const selectorCompounds = [];
  const filePath = getStyleFilePath(root);

  root.walkRules((rule) => {
    for (const selectorListItem of rule.selector.split(',')) {
      selectorCompounds.push(splitSelectorIntoCompounds(selectorListItem));
    }
  });

  let isChanged = true;

  while (isChanged) {
    isChanged = false;

    for (const compounds of selectorCompounds) {
      if (compounds.length === 1) {
        const [singleCompound] = compounds;

        if (hasRegisteredOwnedBlockRoot(ownedRoots, singleCompound)) {
          isChanged = true;
        }

        continue;
      }

      if (!isNestingInsideOwnedBlock(compounds, ownedRoots, filePath)) {
        continue;
      }

      for (const compound of compounds) {
        if (hasRegisteredOwnedBlockRoot(ownedRoots, compound)) {
          isChanged = true;
        }
      }
    }
  }

  return ownedRoots;
}

/**
 * Собирает имена собственных переменных блока, потребляемых через `var()` в стилях файла.
 *
 * @param {PostcssRoot} root Корень стилей.
 * @param {string} blockClassName Слаг блока.
 * @param {string[]} blockClassNames Все слаги базовых блоков файла.
 * @returns {Set<string>} Использованные имена переменных.
 */
function collectUsedVarNamesForBlock(root, blockClassName, blockClassNames) {
  /** @type {Set<string>} */
  const names = new Set();

  root.walkDecls((declaration) => {
    for (const match of declaration.value.matchAll(VAR_REFERENCE)) {
      const [, variableName] = match;

      if (variableName && findOwningBlockClassName(variableName, blockClassNames) === blockClassName) {
        names.add(variableName);
      }
    }
  });

  return names;
}

/**
 * Извлекает имена классов из одной compound-группы селектора.
 *
 * @param {string} compound Фрагмент селектора до combinator'а.
 * @returns {string[]} Имена классов без точки.
 */
function extractClassNamesFromCompound(compound) {
  /** @type {string[]} */
  const classNames = [];

  for (const match of compound.matchAll(CLASS_SELECTOR)) {
    const [, className] = match;
    classNames.push(className);
  }

  return classNames;
}

/**
 * Собирает слаги всех базовых блоков (классы без `__` и `--`) в порядке появления.
 *
 * @param {PostcssRoot} root Корень стилей.
 * @returns {string[]} Слаги блоков.
 */
function findBaseBlockClassNames(root) {
  /** @type {string[]} */
  const blockClassNames = [];
  /** @type {Set<string>} */
  const seen = new Set();

  root.walkRules((rule) => {
    for (const match of rule.selector.matchAll(CLASS_SELECTOR)) {
      const [, candidate] = match;

      if (!candidate.includes('__') && !candidate.includes('--') && !seen.has(candidate)) {
        seen.add(candidate);
        blockClassNames.push(candidate);
      }
    }
  });

  return blockClassNames;
}

/**
 * Ищет совмещение блока и его элемента в одной compound-группе.
 *
 * @param {string} compound Фрагмент селектора до combinator'а.
 * @returns {{ blockClassName: string; elementClassName: string } | null} Нарушение либо `null`.
 */
function findBlockAsElementInCompound(compound) {
  const classNames = extractClassNamesFromCompound(compound);

  for (const blockClassName of classNames) {
    if (!isPureBlockClass(blockClassName)) {
      continue;
    }

    for (const className of classNames) {
      if (!className.includes('__')) {
        continue;
      }

      const elementBlockSlug = getElementBlockSlug(className);

      if (elementBlockSlug === blockClassName) {
        return { blockClassName, elementClassName: className };
      }
    }
  }

  return null;
}

/**
 * Определяет слаг блока по первому BEM-классу без элементов и модификаторов.
 *
 * @param {PostcssRoot} root Корень стилей.
 * @returns {string | undefined} Слаг блока либо `undefined` для не компонентных стилей.
 */
function findBlockClassName(root) {
  /** @type {string | undefined} */
  let blockClassName;

  root.walkRules((rule) => {
    for (const match of rule.selector.matchAll(CLASS_SELECTOR)) {
      const [, candidate] = match;

      if (!candidate.includes('__') && !candidate.includes('--')) {
        blockClassName = candidate;

        return false;
      }
    }

    return undefined;
  });

  return blockClassName;
}

/**
 * Ищет ссылку на чужой блок в одной compound-группе.
 *
 * @param {string} compound Фрагмент селектора до combinator'а.
 * @param {Set<string>} ownedRoots Корневые слаги блоков файла.
 * @param {boolean} isVendorFile Vendor-стили (`vendors/src/**`).
 * @param {string} filePath Путь к файлу стилей.
 * @returns {{ blockRoot: string; className: string; violationType: 'foreign' | 'platform-in-vendor' | 'vendor-in-platform' } | null} Нарушение либо `null`.
 */
function findForeignBlockInCompound(compound, ownedRoots, isVendorFile, filePath) {
  for (const className of extractClassNamesFromCompound(compound)) {
    const blockRoot = getBlockRoot(className);
    const violationType = classifyClassRootViolation(blockRoot, ownedRoots, isVendorFile, filePath);

    if (violationType !== null) {
      return { blockRoot, className, violationType };
    }
  }

  return null;
}

/**
 * Определяет блок-владелец переменной по самому длинному совпадающему префиксу.
 *
 * @param {string} variableName Имя переменной.
 * @param {string[]} blockClassNames Слаги базовых блоков файла.
 * @returns {string | undefined} Слаг владельца либо `undefined`.
 */
function findOwningBlockClassName(variableName, blockClassNames) {
  /** @type {string | undefined} */
  let owningBlockClassName;
  let longestMatch = 0;

  for (const blockClassName of blockClassNames) {
    const prefix = `--${blockClassName}`;

    if (!isOwnVariable(variableName, prefix)) {
      continue;
    }

    if (blockClassName.length > longestMatch) {
      longestMatch = blockClassName.length;
      owningBlockClassName = blockClassName;
    }
  }

  return owningBlockClassName;
}

/**
 * Формирует текст нарушения для правила `no-foreign-block-selectors`.
 *
 * @param {{ blockRoot: string; className: string; violationType: 'foreign' | 'platform-in-vendor' | 'vendor-in-platform' }} violation Нарушение.
 * @param {import('./lint-messages/en.js').StylelintMessages} messages
 * @returns {string} Сообщение.
 */
function formatForeignBlockViolationMessage(violation, messages) {
  if (violation.violationType === 'platform-in-vendor') {
    return messages.platformBlockInVendor(violation.className);
  }

  if (violation.violationType === 'vendor-in-platform') {
    return messages.vendorBlockInPlatform(violation.className);
  }

  return messages.foreignBlockSelector(violation.className, violation.blockRoot);
}

/**
 * Возвращает корневой слаг BEM-блока или kebab-case блока по имени класса.
 *
 * @param {string} className Имя класса.
 * @returns {string} Корневой слаг блока.
 */
function getBlockRoot(className) {
  const elementDelimiterIndex = className.indexOf('__');

  if (elementDelimiterIndex !== -1) {
    return className.slice(0, elementDelimiterIndex);
  }

  const modifierDelimiterIndex = className.indexOf('--');

  if (modifierDelimiterIndex !== -1) {
    return className.slice(0, modifierDelimiterIndex);
  }

  return className;
}

/**
 * Возвращает слаг блока для BEM-элемента.
 *
 * @param {string} className Имя класса.
 * @returns {string | null} Слаг блока либо `null`, если это не элемент.
 */
function getElementBlockSlug(className) {
  const elementDelimiterIndex = className.indexOf('__');

  if (elementDelimiterIndex === -1) {
    return null;
  }

  return className.slice(0, elementDelimiterIndex);
}

/**
 * Возвращает путь к файлу стилей из postcss root.
 *
 * @param {PostcssRoot} root Корень стилей.
 * @returns {string} Нормализованный путь к файлу либо пустая строка.
 */
function getStyleFilePath(root) {
  if (root.source === undefined) {
    return '';
  }

  const { file, from } = root.source.input;

  return from || file || '';
}

/**
 * Проверяет, содержит ли значение декларации запрещённые `px`.
 *
 * @param {PostcssDeclaration} declaration Узел декларации.
 * @param {string} filePath Путь к файлу стилей.
 * @returns {boolean} Результат проверки.
 */
function hasDisallowedPxInValue(declaration, filePath) {
  const { parent, prop, value } = declaration;
  const matches = [...value.matchAll(PX_UNIT)];

  if (matches.length === 0) {
    return false;
  }

  if (prop === 'font-size' && isHtmlRule(parent) && isNormalizeStyleFile(filePath)) {
    return false;
  }

  for (const match of matches) {
    const [, numericPart] = match;

    if (!PX_ALLOWED_LENGTHS.has(numericPart)) {
      return true;
    }
  }

  return false;
}

/**
 * Регистрирует корневые слаги классов из compound-группы.
 *
 * @param {Set<string>} ownedRoots Корневые слаги блоков файла.
 * @param {string} compound Фрагмент селектора до combinator'а.
 * @returns {boolean} `true`, если множество изменилось.
 */
function hasRegisteredOwnedBlockRoot(ownedRoots, compound) {
  let isChanged = false;

  for (const className of extractClassNamesFromCompound(compound)) {
    const blockRoot = getBlockRoot(className);

    if (!ownedRoots.has(blockRoot)) {
      ownedRoots.add(blockRoot);
      isChanged = true;
    }
  }

  return isChanged;
}

/**
 * Проверяет, разрешён ли корневой слаг platform-блока в текущем файле.
 *
 * @param {string} blockRoot Корневой слаг класса.
 * @param {Set<string>} ownedRoots Корневые слаги блоков файла.
 * @returns {boolean} Результат проверки.
 */
function isAllowedPlatformClassRoot(blockRoot, ownedRoots) {
  if (ownedRoots.has(blockRoot)) {
    return true;
  }

  for (const ownedRoot of ownedRoots) {
    if (isSubordinateBlockRoot(ownedRoot, blockRoot)) {
      return true;
    }
  }

  return false;
}

/**
 * Проверяет, разрешён ли корневой слаг WYSIWYG-хелпера в `content.css`.
 *
 * @param {string} blockRoot Корневой слаг класса.
 * @returns {boolean} Результат проверки.
 */
function isContentHelperClassRoot(blockRoot) {
  return CONTENT_HELPER_CLASS_ROOTS.includes(blockRoot);
}

/**
 * Проверяет, является ли файл стилями WYSIWYG-контента (`content.css`).
 *
 * @param {string} filePath Абсолютный или относительный путь к файлу.
 * @returns {boolean} Результат проверки.
 */
function isContentStyleFile(filePath) {
  return filePath.replaceAll('\\', '/').endsWith(CONTENT_STYLES_PATH_SUFFIX);
}

/**
 * Проверяет, является ли узел правилом с селектором `html`.
 *
 * @param {PostcssDeclaration['parent']} parentNode Родитель декларации.
 * @returns {boolean} Результат проверки.
 */
function isHtmlRule(parentNode) {
  if (!parentNode || parentNode.type !== 'rule') {
    return false;
  }

  return parentNode.selectors.some((selector) => selector.trim() === 'html');
}

/**
 * Проверяет, описывает ли селектор вложенность внутри уже owned-блока.
 *
 * @param {string[]} compounds Compound-группы селектора.
 * @param {Set<string>} ownedRoots Корневые слаги блоков файла.
 * @param {string} filePath Путь к файлу стилей.
 * @returns {boolean} Результат проверки.
 */
function isNestingInsideOwnedBlock(compounds, ownedRoots, filePath) {
  const firstCompound = compounds[0] ?? '';
  const lastCompound = compounds[compounds.length - 1] ?? '';
  const firstRoots = extractClassNamesFromCompound(firstCompound).map(getBlockRoot);
  const lastRoots = extractClassNamesFromCompound(lastCompound).map(getBlockRoot);
  const isDescendantOfFirstRoots =
    firstRoots.length > 0 &&
    lastRoots.length > 0 &&
    lastRoots.every((lastRoot) => firstRoots.some((firstRoot) => isSubordinateBlockRoot(firstRoot, lastRoot)));

  if (isDescendantOfFirstRoots) {
    return true;
  }

  if (
    isContentStyleFile(filePath) &&
    ownedRoots.has(CONTENT_BLOCK_ROOT) &&
    firstRoots.includes(CONTENT_BLOCK_ROOT) &&
    lastRoots.length > 0 &&
    lastRoots.every((lastRoot) => isContentHelperClassRoot(lastRoot))
  ) {
    return true;
  }

  return (
    firstRoots.length === 0 &&
    lastRoots.length > 0 &&
    lastRoots.every((lastRoot) => [...ownedRoots].some((ownedRoot) => isSubordinateBlockRoot(ownedRoot, lastRoot)))
  );
}

/**
 * Проверяет, является ли файл `normalize.css`.
 *
 * @param {string} filePath Абсолютный или относительный путь к файлу.
 * @returns {boolean} Результат проверки.
 */
function isNormalizeStyleFile(filePath) {
  return filePath.replaceAll('\\', '/').endsWith(NORMALIZE_STYLES_PATH_SUFFIX);
}

/**
 * Проверяет, относится ли имя переменной к собственному API блока.
 *
 * @param {string} variableName Имя переменной.
 * @param {string} prefix Префикс собственного API блока.
 * @returns {boolean} Результат проверки.
 */
function isOwnVariable(variableName, prefix) {
  return variableName === prefix || variableName.startsWith(`${prefix}-`);
}

/**
 * Проверяет, является ли класс чистым BEM-блоком (без `__` и `--`).
 *
 * @param {string} className Имя класса.
 * @returns {boolean} Результат проверки.
 */
function isPureBlockClass(className) {
  return !className.includes('__') && !className.includes('--');
}

/**
 * Проверяет, относится ли дочерний блок к иерархии родительского (BEM или vendor-prefix).
 *
 * @param {string} parentRoot Корневой слаг родителя.
 * @param {string} childRoot Корневой слаг потомка.
 * @returns {boolean} Результат проверки.
 */
function isSubordinateBlockRoot(parentRoot, childRoot) {
  return childRoot === parentRoot || childRoot.startsWith(`${parentRoot}__`) || childRoot.startsWith(`${parentRoot}-`);
}

/**
 * Проверяет, относится ли корневой слаг к vendor UI.
 *
 * @param {string} blockRoot Корневой слаг класса.
 * @returns {boolean} Результат проверки.
 */
function isVendorBlockRoot(blockRoot) {
  return VENDOR_BLOCK_ROOTS.some(
    (vendorRoot) => blockRoot === vendorRoot || isSubordinateBlockRoot(vendorRoot, blockRoot),
  );
}

/**
 * Проверяет, является ли файл vendor-стилями (`vendors/src/**`).
 *
 * @param {string} filePath Абсолютный или относительный путь к файлу.
 * @returns {boolean} Результат проверки.
 */
function isVendorStyleFile(filePath) {
  return filePath.replaceAll('\\', '/').includes(VENDOR_STYLES_PATH_SEGMENT);
}

/**
 * Разбирает текст cssdoc-блока на записи `@cssprop`.
 *
 * @param {string} commentText Текст комментария без ограничителей.
 * @param {import('./lint-messages/en.js').StylelintMessages} messages
 * @returns {ParsedCsspropComment} Имена записей и структурные нарушения.
 */
function parseCsspropComment(commentText, messages) {
  /** @type {Set<string>} */
  const variableNames = new Set();
  /** @type {string[]} */
  const problems = [];

  for (const rawLine of commentText.split('\n')) {
    const line = rawLine.trim().replace(/^\*+\s*/, '');

    if (!line.startsWith('@cssprop')) {
      continue;
    }

    const match = CSSPROP_ENTRY.exec(line);

    if (match === null) {
      problems.push(messages.malformedEntry(line));

      continue;
    }

    const { description, variableName } = /** @type {CsspropGroups} */ (match.groups ?? {});

    if (variableName === undefined) {
      continue;
    }

    if (description === undefined) {
      problems.push(messages.missingDescription(variableName));

      continue;
    }

    variableNames.add(variableName);

    const openCount = (description.match(/\[/g) ?? []).length;
    const closeCount = (description.match(/\]/g) ?? []).length;

    if (openCount !== closeCount) {
      problems.push(messages.unbalancedFallback(variableName));

      continue;
    }

    const fallbackMatch = TRAILING_FALLBACK.exec(description);

    if (fallbackMatch?.groups?.fallback === '') {
      problems.push(messages.emptyFallback(variableName));
    }
  }

  return { problems, variableNames };
}

/**
 * Преобразует PascalCase имени компонента в kebab-case слаг BEM-блока.
 *
 * @param {string} fileBaseName Имя файла без расширения.
 * @returns {string} Слаг блока.
 */
function pascalToKebab(fileBaseName) {
  return fileBaseName
    .replaceAll(/([a-z\d])([A-Z])/gu, '$1-$2')
    .replaceAll(/([A-Z])([A-Z][a-z])/gu, '$1-$2')
    .toLowerCase();
}

/**
 * Сверяет множества использованных и задокументированных переменных блока.
 *
 * @param {BlockAnchor} anchor Привязка к блоку.
 * @param {BlockCoverage} coverage Множества имён и слаг блока.
 * @param {StylelintResult} result Результат линтирования.
 * @param {StylelintMessages} messages Тексты сообщений выбранной локали.
 * @returns {void}
 */
function reportCoverageGaps(anchor, coverage, result, messages) {
  const { blockClassName, documentedNames, usedNames } = coverage;

  if (usedNames.size === 0 && documentedNames.size === 0) {
    return;
  }

  for (const variableName of documentedNames) {
    if (!usedNames.has(variableName)) {
      reportProblem(
        anchor.commentNode ?? anchor.ruleNode,
        messages.unusedEntry(variableName),
        result,
        RULE_BLOCK_VARS_CSSDOC,
      );
    }
  }

  const missingNames = [...usedNames].filter((variableName) => !documentedNames.has(variableName)).sort();

  if (missingNames.length > 0) {
    reportProblem(
      anchor.ruleNode,
      messages.missingDocumentation(missingNames, blockClassName),
      result,
      RULE_BLOCK_VARS_CSSDOC,
    );
  }
}

/**
 * Докладывает нарушение от имени правила stylelint.
 *
 * @param {import('postcss').Node} node Узел, к которому привязано сообщение.
 * @param {string} message Текст сообщения.
 * @param {import('stylelint').PostcssResult} result Результат линтирования.
 * @param {string} ruleName Имя правила.
 * @returns {void}
 */
function reportProblem(node, message, result, ruleName) {
  stylelint.utils.report({ message, node, result, ruleName });
}

/**
 * Находит базовое правило блока и cssdoc-блок над ним.
 *
 * @param {PostcssRoot} root Корень стилей.
 * @param {string} blockClassName Слаг блока.
 * @returns {BlockAnchor | null} Привязка к блоку либо `null`, если блок не найден.
 */
function resolveBlockAnchor(root, blockClassName) {
  const blockPattern = new RegExp(`\\.${blockClassName}(?![a-zA-Z0-9_-])`);

  for (const node of root.nodes) {
    if (node.type === 'rule' && blockPattern.test(node.selector)) {
      const previous = node.prev();

      return {
        commentNode: previous?.type === 'comment' && previous.text.includes('@cssprop') ? previous : null,
        ruleNode: node,
      };
    }
  }

  return null;
}

/**
 * Возвращает ожидаемый слаг BEM-блока для стилей компонента либо `null`,
 * если файл не является листом компонента (глобальные либо посторонние стили).
 *
 * Component-стили лежат в `src/components/**`: для модульного листа `index.css`
 * имя склеивается из папок под `components` дефисом
 * (`components/ui/button/index.css` → `ui-button`); именованные листы
 * (`Dialog.css`) дают слаг из имени файла. Глобальные листы (`global.css`,
 * `*.global.css`) компоненту не сопоставлены.
 *
 * @param {string} filePath Путь к файлу стилей.
 * @returns {string | null} Ожидаемый слаг блока либо `null`.
 */
function resolveComponentSlug(filePath) {
  const normalized = filePath.replaceAll('\\', '/');
  const fileBaseName = path.basename(normalized, path.extname(normalized));

  if (fileBaseName === '' || fileBaseName === 'global' || fileBaseName.endsWith('.global')) {
    return null;
  }

  if (fileBaseName !== 'index') {
    return pascalToKebab(fileBaseName);
  }

  const segments = normalized.split('/').slice(0, -1);
  const anchor = segments.lastIndexOf(COMPONENTS_DIR_NAME);

  if (anchor === -1) {
    return null;
  }

  const folders = segments.slice(anchor + 1);

  if (folders.length === 0) {
    return null;
  }

  return pascalToKebab(folders.join('-'));
}

/**
 * Правило: базовые BEM-блоки в листе стилей должны соответствовать имени компонента.
 *
 * @param {boolean | null} isEnabled Первичная опция правила.
 * @param {unknown} [secondary] Дополнительные опции (`messagesLocale`).
 * @returns {(root: PostcssRoot, result: StylelintResult) => void} Visitor корня стилей.
 */
function ruleBlockMatchesComponent(isEnabled, secondary) {
  const messages = getMessages(resolveMessagesLocale(secondary));

  return (root, result) => {
    if (
      !stylelint.utils.validateOptions(result, RULE_BLOCK_MATCHES_COMPONENT, {
        actual: isEnabled,
        possible: [true],
      })
    ) {
      return;
    }

    const filePath = root.source?.input.from ?? '';
    const expectedSlug = resolveComponentSlug(filePath);

    if (expectedSlug === null) {
      return;
    }

    const blockClassNames = findBaseBlockClassNames(root);

    if (blockClassNames.length === 0) {
      return;
    }

    for (const blockClassName of blockClassNames) {
      if (blockClassName === expectedSlug || blockClassName.startsWith(`${expectedSlug}-`)) {
        continue;
      }

      const anchor = resolveBlockAnchor(root, blockClassName);

      if (anchor === null) {
        continue;
      }

      reportProblem(
        anchor.ruleNode,
        messages.blockMismatch(blockClassName, expectedSlug),
        result,
        RULE_BLOCK_MATCHES_COMPONENT,
      );
    }

    if (blockClassNames.length === 1) {
      const [onlyBlock] = blockClassNames;

      if (onlyBlock !== expectedSlug) {
        const anchor = resolveBlockAnchor(root, onlyBlock);

        if (anchor !== null) {
          reportProblem(
            anchor.ruleNode,
            messages.singleBlockMismatch(onlyBlock, expectedSlug),
            result,
            RULE_BLOCK_MATCHES_COMPONENT,
          );
        }
      }
    }
  };
}

/**
 * Правило: каждое использование собственной переменной блока покрыто записью `@cssprop`
 * в cssdoc-блоке непосредственно над базовым селектором соответствующего блока.
 *
 * @param {boolean | null} isEnabled Первичная опция правила.
 * @param {unknown} secondary Вторичные опции: читается только `messagesLocale`.
 * @returns {(root: PostcssRoot, result: StylelintResult) => void} Visitor корня стилей.
 */
function ruleBlockVarsCssdoc(isEnabled, secondary) {
  const messages = getMessages(resolveMessagesLocale(secondary));

  return (root, result) => {
    if (
      !stylelint.utils.validateOptions(result, RULE_BLOCK_VARS_CSSDOC, {
        actual: isEnabled,
        possible: [true],
      })
    ) {
      return;
    }

    const blockClassNames = findBaseBlockClassNames(root);

    if (blockClassNames.length === 0) {
      return;
    }

    for (const blockClassName of blockClassNames) {
      const anchor = resolveBlockAnchor(root, blockClassName);

      if (anchor === null) {
        continue;
      }

      const documentedNames =
        anchor.commentNode === null
          ? /** @type {Set<string>} */ (new Set())
          : collectDocumentedNames(anchor.commentNode, result, messages);

      reportCoverageGaps(
        anchor,
        {
          blockClassName,
          documentedNames,
          usedNames: collectUsedVarNamesForBlock(root, blockClassName, blockClassNames),
        },
        result,
        messages,
      );
    }
  };
}

/**
 * Правило: запрещает совмещение BEM-блока и его элемента на одном узле.
 *
 * @param {boolean | null} isEnabled Первичная опция правила.
 * @param {unknown} secondary Вторичные опции: читается только `messagesLocale`.
 * @returns {(root: PostcssRoot, result: StylelintResult) => void} Visitor корня стилей.
 */
function ruleNoBlockAsElement(isEnabled, secondary) {
  const messages = getMessages(resolveMessagesLocale(secondary));

  return (root, result) => {
    if (
      !stylelint.utils.validateOptions(result, RULE_NO_BLOCK_AS_ELEMENT, {
        actual: isEnabled,
        possible: [true],
      })
    ) {
      return;
    }

    root.walkRules((rule) => {
      for (const selectorListItem of rule.selector.split(',')) {
        for (const compound of splitSelectorIntoCompounds(selectorListItem)) {
          const violation = findBlockAsElementInCompound(compound);

          if (violation !== null) {
            reportProblem(
              rule,
              messages.blockAsElement(violation.blockClassName, violation.elementClassName),
              result,
              RULE_NO_BLOCK_AS_ELEMENT,
            );
          }
        }
      }
    });
  };
}

/**
 * Правило: запрещает объявление собственных переменных блока на селекторе.
 *
 * @param {boolean | null} isEnabled Первичная опция правила.
 * @param {unknown} secondary Вторичные опции: читается только `messagesLocale`.
 * @returns {(root: PostcssRoot, result: StylelintResult) => void} Visitor корня стилей.
 */
function ruleNoBlockVarDeclarations(isEnabled, secondary) {
  const messages = getMessages(resolveMessagesLocale(secondary));

  return (root, result) => {
    if (
      !stylelint.utils.validateOptions(result, RULE_NO_BLOCK_VAR_DECLARATIONS, {
        actual: isEnabled,
        possible: [true],
      })
    ) {
      return;
    }

    const blockClassName = findBlockClassName(root);

    if (blockClassName === undefined) {
      return;
    }

    const prefix = `--${blockClassName}`;

    root.walkDecls((declaration) => {
      if (!declaration.prop.startsWith('--')) {
        return;
      }

      if (isOwnVariable(declaration.prop, prefix)) {
        reportProblem(
          declaration,
          messages.forbiddenDeclaration(declaration.prop),
          result,
          RULE_NO_BLOCK_VAR_DECLARATIONS,
        );
      }
    });
  };
}

/**
 * Правило: запрещает селекторы на BEM-блоки, не объявленные в текущем файле.
 *
 * @param {boolean | null} isEnabled Первичная опция правила.
 * @param {unknown} secondary Вторичные опции: читается только `messagesLocale`.
 * @returns {(root: PostcssRoot, result: StylelintResult) => void} Visitor корня стилей.
 */
function ruleNoForeignBlockSelectors(isEnabled, secondary) {
  const messages = getMessages(resolveMessagesLocale(secondary));

  return (root, result) => {
    if (
      !stylelint.utils.validateOptions(result, RULE_NO_FOREIGN_BLOCK_SELECTORS, {
        actual: isEnabled,
        possible: [true],
      })
    ) {
      return;
    }

    const ownedRoots = collectOwnedBlockRoots(root);

    if (ownedRoots.size === 0) {
      return;
    }

    const filePath = getStyleFilePath(root);
    const isVendorFile = isVendorStyleFile(filePath);

    root.walkRules((rule) => {
      for (const selectorListItem of rule.selector.split(',')) {
        for (const compound of splitSelectorIntoCompounds(selectorListItem)) {
          if (extractClassNamesFromCompound(compound).length === 0) {
            continue;
          }

          const violation = findForeignBlockInCompound(compound, ownedRoots, isVendorFile, filePath);

          if (violation !== null) {
            reportProblem(
              rule,
              formatForeignBlockViolationMessage(violation, messages),
              result,
              RULE_NO_FOREIGN_BLOCK_SELECTORS,
            );
          }
        }
      }
    });
  };
}

/**
 * Правило: запрещает вложенный `&[attr]` внутри `:global(...)`.
 *
 * @param {boolean | null} isEnabled Первичная опция правила.
 * @param {unknown} secondary Вторичные опции: читается только `messagesLocale`.
 * @returns {(root: PostcssRoot, result: StylelintResult) => void} Visitor корня стилей.
 */
function ruleNoNestedGlobalAttributeSelectors(isEnabled, secondary) {
  const messages = getMessages(resolveMessagesLocale(secondary));

  return (root, result) => {
    if (
      !stylelint.utils.validateOptions(result, RULE_NO_NESTED_GLOBAL_ATTRIBUTE_SELECTORS, {
        actual: isEnabled,
        possible: [true],
      })
    ) {
      return;
    }

    root.walkRules((rule) => {
      const { parent } = rule;

      if (parent?.type !== 'rule' || !parent.selector.includes(':global(')) {
        return;
      }

      for (const selectorListItem of rule.selector.split(',')) {
        const trimmedSelector = selectorListItem.trim();

        if (!NESTED_GLOBAL_ATTRIBUTE_SELECTOR.test(trimmedSelector)) {
          continue;
        }

        reportProblem(
          rule,
          messages.nestedGlobalAttributeSelector(trimmedSelector),
          result,
          RULE_NO_NESTED_GLOBAL_ATTRIBUTE_SELECTORS,
        );
      }
    });
  };
}

/**
 * Правило: запрещает `px` в декларациях вне явных исключений.
 *
 * @param {boolean | null} isEnabled Первичная опция правила.
 * @param {unknown} secondary Вторичные опции: читается только `messagesLocale`.
 * @returns {(root: PostcssRoot, result: StylelintResult) => void} Visitor корня стилей.
 */
function ruleNoPxUnits(isEnabled, secondary) {
  const messages = getMessages(resolveMessagesLocale(secondary));

  return (root, result) => {
    if (
      !stylelint.utils.validateOptions(result, RULE_NO_PX_UNITS, {
        actual: isEnabled,
        possible: [true],
      })
    ) {
      return;
    }

    const filePath = getStyleFilePath(root);

    root.walkDecls((declaration) => {
      if (!hasDisallowedPxInValue(declaration, filePath)) {
        return;
      }

      reportProblem(declaration, messages.noPxUnits(), result, RULE_NO_PX_UNITS);
    });
  };
}

/**
 * Делит селектор на compound-группы по combinator'ам.
 *
 * @param {string} selector Фрагмент списка селекторов.
 * @returns {string[]} Compound-группы.
 */
function splitSelectorIntoCompounds(selector) {
  /** @type {string[]} */
  const compounds = [];
  let current = '';
  let parenthesisDepth = 0;

  for (const char of selector.trim()) {
    if (char === '(') {
      parenthesisDepth += 1;
      current += char;

      continue;
    }

    if (char === ')') {
      parenthesisDepth -= 1;
      current += char;

      continue;
    }

    if (parenthesisDepth === 0 && /[\s>+~]/.test(char)) {
      if (current.trim() !== '') {
        compounds.push(current.trim());
      }

      current = '';

      continue;
    }

    current += char;
  }

  if (current.trim() !== '') {
    compounds.push(current.trim());
  }

  return compounds;
}

export { moteCssStylelintPlugins as default };
