/**
 * Hygiene ESLint rules. Registered on `@mote-js/eslint-plugin` as `mote/*`.
 */
import path from 'node:path';
import { AST_NODE_TYPES, type TSESLint, type TSESTree } from '@typescript-eslint/utils';
import { minimatch } from 'minimatch';

import { booleanFlagNamingRule } from './boolean-flag-naming.js';

/** Glob-списки правила forbidden-filename-patterns. */
type FilenamePatternsOption = { allow?: string[]; forbid?: string[] };

/** Опции правила: объект конфигурации необязателен при голой severity. */
type FilenamePatternsOptions = [FilenamePatternsOption?];

/** Идентификаторы сообщений трёх hygiene-правил с общей таблицей. */
type HygieneMessageId = 'classSuffixIdentifier' | 'forbiddenFilenamePattern' | 'requiresCatch';

/** Контекст правила, не принимающего опций. */
type HygieneRuleContext = TSESLint.RuleContext<HygieneMessageId, []>;

/** Имена строк CSS-классов не должны оканчиваться на Class (похоже на метод) */
const FORBIDDEN_CLASS_SUFFIX_PATTERN = /^[a-z][\dA-Za-z]*Class$/u;

/** Сегменты пути, для которых правило имён файлов не выполняется */
const IGNORED_FILENAME_PATH_SEGMENTS = new Set(['build', 'node_modules']);

const MESSAGES = {
  classSuffixIdentifier:
    'Identifier "{{name}}" must be className or {context}ClassName for CSS class strings — *Class reads like a method name.',
  forbiddenFilenamePattern: 'Filename "{{path}}" matches forbidden pattern "{{pattern}}".',
  requiresCatch:
    'Void-ed promise "{{snippet}}" never handles rejections — add ".catch(...)" or ".then(onFulfilled, onRejected)".',
};

/** Лимит длины фрагмента кода в сообщении об ошибке */
const SNIPPET_MAX_LENGTH = 80;

const forbiddenFilenamePatternsRule: TSESLint.RuleModule<HygieneMessageId, FilenamePatternsOptions> = {
  /**
   * @param context Контекст правила.
   * @returns Посетители узлов.
   */
  create(context) {
    const [{ allow = [], forbid = [] } = {}] = context.options;

    return {
      /**
       * Проверяет имя файла относительно корня workspace.
       *
       * @param node Корневой Program.
       * @returns
       */
      Program(node) {
        const absolutePath = path.resolve(context.physicalFilename);

        if (absolutePath.includes('<')) {
          return;
        }

        const relativePath = posixPathRelativeToCwd(absolutePath, context.cwd);

        if (!relativePath || isIgnoredFilenamePath(relativePath)) {
          return;
        }

        if (allow.some((pattern) => isFilenamePatternMatch(pattern, relativePath))) {
          return;
        }

        for (const pattern of forbid) {
          if (isFilenamePatternMatch(pattern, relativePath)) {
            context.report({
              data: { path: relativePath, pattern },
              messageId: 'forbiddenFilenamePattern',
              node,
            });

            return;
          }
        }
      },
    };
  },
  meta: {
    docs: {
      description: 'Forbid file paths matching configured glob patterns (optional allow list).',
    },
    messages: MESSAGES,
    schema: [
      {
        additionalProperties: false,
        properties: {
          allow: {
            items: { type: 'string' },
            type: 'array',
          },
          forbid: {
            items: { type: 'string' },
            minItems: 1,
            type: 'array',
          },
        },
        required: ['forbid'],
        type: 'object',
      },
    ],
    type: 'problem',
  },
};

const noClassSuffixIdentifierRule: TSESLint.RuleModule<HygieneMessageId> = {
  /**
   * @param context Контекст правила.
   * @returns Посетители узлов.
   */
  create(context) {
    return {
      /**
       * @param node Узел стрелочной функции.
       * @returns
       */
      ArrowFunctionExpression(node) {
        for (const parameterNode of node.params) {
          reportForbiddenClassSuffixPattern(context, parameterNode);
        }
      },
      /**
       * @param node Узел объявления функции.
       * @returns
       */
      FunctionDeclaration(node) {
        for (const parameterNode of node.params) {
          reportForbiddenClassSuffixPattern(context, parameterNode);
        }
      },
      /**
       * @param node Узел function expression.
       * @returns
       */
      FunctionExpression(node) {
        for (const parameterNode of node.params) {
          reportForbiddenClassSuffixPattern(context, parameterNode);
        }
      },
      /**
       * @param declaratorNode Узел декларатора.
       * @returns
       */
      VariableDeclarator(declaratorNode) {
        const { id, init } = declaratorNode;

        if (
          init &&
          (init.type === AST_NODE_TYPES.ArrowFunctionExpression || init.type === AST_NODE_TYPES.FunctionExpression)
        ) {
          return;
        }

        reportForbiddenClassSuffixPattern(context, id);
      },
    };
  },
  meta: {
    docs: {
      description: 'Disallow *Class identifiers for CSS class string values — use className or *ClassName.',
    },
    messages: MESSAGES,
    schema: [],
    type: 'problem',
  },
};

const voidRequiresCatchRule: TSESLint.RuleModule<HygieneMessageId> = {
  /**
   * @param context Контекст правила.
   * @returns Посетители узлов.
   */
  create(context) {
    return {
      /**
       * Посетитель инструкций-выражений.
       *
       * @param statementNode Узел инструкции.
       * @returns
       */
      ExpressionStatement(statementNode) {
        const { expression } = statementNode;

        if (expression.type !== AST_NODE_TYPES.UnaryExpression || expression.operator !== 'void') {
          return;
        }

        if (!isPromiseWithoutHandler(expression.argument)) {
          return;
        }

        context.report({
          data: {
            snippet: resolveSnippet(context.sourceCode.getText(expression)),
          },
          messageId: 'requiresCatch',
          node: expression,
        });
      },
    };
  },
  meta: {
    docs: {
      description: 'Require a rejection handler on every void-ed promise statement.',
    },
    messages: MESSAGES,
    schema: [],
    type: 'problem',
  },
};

/** Плагин dev-only правил ESLint (snapshot site-platform) */
const hygieneRulesPlugin = {
  rules: {
    'boolean-flag-naming': booleanFlagNamingRule,
    'forbidden-filename-patterns': forbiddenFilenamePatternsRule,
    'no-class-suffix-identifier': noClassSuffixIdentifierRule,
    'void-requires-catch': voidRequiresCatchRule,
  },
};

/**
 * Сопоставляет POSIX-путь с glob (dot + matchBase).
 *
 * @param pattern Glob от корня репозитория.
 * @param relativePath POSIX-путь к файлу.
 * @returns
 */
function isFilenamePatternMatch(pattern: string, relativePath: string): boolean {
  return minimatch(relativePath, pattern, { dot: true, matchBase: true });
}

/**
 * Игнорируется ли файл по сегментам пути (node_modules и артефакты сборки).
 *
 * @param relativePath POSIX-путь от корня репозитория.
 * @returns
 */
function isIgnoredFilenamePath(relativePath: string): boolean {
  const segments = relativePath.split('/');

  return segments.some((segment) => IGNORED_FILENAME_PATH_SEGMENTS.has(segment));
}

/**
 * Путь относительно cwd в POSIX-слэшах либо null, если файл вне workspace.
 *
 * @param absolutePath Абсолютный путь к файлу.
 * @param cwd Корень workspace для относительного пути.
 * @returns Относительный POSIX-путь.
 */
function posixPathRelativeToCwd(absolutePath: string, cwd: string): null | string {
  const relative = path.relative(cwd, absolutePath);

  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    return null;
  }

  return relative.split(path.sep).join('/');
}

/**
 * Рекурсивно проверяет паттерн параметра на запрещённый суффикс *Class.
 *
 * @param context Контекст правила.
 * @param patternNode Паттерн параметра или binding.
 * @returns
 */
function reportForbiddenClassSuffixPattern(context: HygieneRuleContext, patternNode: TSESTree.Node): void {
  if (patternNode.type === AST_NODE_TYPES.Identifier) {
    if (!FORBIDDEN_CLASS_SUFFIX_PATTERN.test(patternNode.name)) {
      return;
    }

    context.report({
      data: { name: patternNode.name },
      messageId: 'classSuffixIdentifier',
      node: patternNode,
    });

    return;
  }

  if (patternNode.type === AST_NODE_TYPES.AssignmentPattern) {
    reportForbiddenClassSuffixPattern(context, patternNode.left);

    return;
  }

  if (patternNode.type !== AST_NODE_TYPES.ObjectPattern) {
    return;
  }

  for (const propertyNode of patternNode.properties) {
    if (propertyNode.type === AST_NODE_TYPES.RestElement) {
      reportForbiddenClassSuffixPattern(context, propertyNode.argument);
      continue;
    }

    reportForbiddenClassSuffixPattern(context, propertyNode.value);
  }
}

/**
 * Извлекает имя свойства из узла ключа члена.
 *
 * @param propertyNode Ключ MemberExpression.
 * @returns Имя свойства либо пустая строка.
 */
function resolvePropertyName(propertyNode: TSESTree.MemberExpression['property']): string {
  if (propertyNode.type === AST_NODE_TYPES.Identifier) {
    return propertyNode.name;
  }

  if (propertyNode.type === AST_NODE_TYPES.Literal) {
    return typeof propertyNode.value === 'string' ? propertyNode.value : '';
  }

  return '';
}

/**
 * Распознаёт вызовы .catch(...) и .then(onFulfilled, onRejected); .finally обработчиком не считается.
 *
 * @param callNode Узел вызова.
 * @returns Результат проверки.
 */
function isRejectionHandlerCall(callNode: TSESTree.CallExpression): boolean {
  const { callee } = callNode;

  if (callee.type !== AST_NODE_TYPES.MemberExpression) {
    return false;
  }

  const propertyName = resolvePropertyName(callee.property);

  if (propertyName === 'catch') {
    return true;
  }

  return propertyName === 'then' && callNode.arguments.length >= 2;
}

/**
 * Проверяет, что цепочка вызовов содержит обработчик реджекта.
 *
 * @param expression Узел цепочки.
 * @returns Найден ли обработчик реджекта.
 */
function hasRejectionHandlerInChain(expression: TSESTree.Expression | TSESTree.Super): boolean {
  if (expression.type === AST_NODE_TYPES.ChainExpression) {
    return hasRejectionHandlerInChain(expression.expression);
  }

  if (expression.type === AST_NODE_TYPES.CallExpression) {
    return isRejectionHandlerCall(expression) || hasRejectionHandlerInChain(expression.callee);
  }

  if (expression.type === AST_NODE_TYPES.MemberExpression) {
    return hasRejectionHandlerInChain(expression.object);
  }

  return false;
}

/**
 * Определяет, является ли выражение после void вызовом промиса без обработки реджекта.
 *
 * @param expression Аргумент оператора void.
 * @returns Результат проверки.
 */
function isPromiseWithoutHandler(expression: TSESTree.Expression): boolean {
  const target = expression.type === AST_NODE_TYPES.ChainExpression ? expression.expression : expression;

  return target.type === AST_NODE_TYPES.CallExpression && !hasRejectionHandlerInChain(target);
}

/**
 * Схлопывает фрагмент кода в одну строку и ограничивает его длину.
 *
 * @param text Исходный текст узла.
 * @returns Фрагмент для сообщения об ошибке.
 */
function resolveSnippet(text: string): string {
  const singleLine = text.replaceAll(/\s+/gu, ' ').trim();

  return singleLine.length > SNIPPET_MAX_LENGTH ? `${singleLine.slice(0, SNIPPET_MAX_LENGTH)}…` : singleLine;
}

export { hygieneRulesPlugin };
