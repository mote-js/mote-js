/**
 * Hygiene ESLint rules. Registered on `@mote-js/eslint-plugin` as `mote/*`.
 */
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { AST_NODE_TYPES, type TSESLint, type TSESTree } from '@typescript-eslint/utils';
import { minimatch } from 'minimatch';

import { booleanFlagNamingRule } from './boolean-flag-naming.js';

/**
 * Glob-списки правила forbidden-filename-patterns.
 *
 * `allow` — путь законен по форме; `forbid` — запрещённые имена. `requiresModulePair` уточняет законный
 * путь: имя теста обязано совпадать с модулем, лежащим рядом с его `tests/`. Проверка читает файловую
 * систему, поэтому остаётся выключенной в самом правиле: конвенцию включает стек (`mote/*`), а хост,
 * которому нужен только запрет по glob, получает ровно то, что написал.
 */
type FilenamePatternsOption = { allow?: string[]; forbid?: string[]; requiresModulePair?: boolean };

/** Опции правила: объект конфигурации необязателен при голой severity. */
type FilenamePatternsOptions = [FilenamePatternsOption?];

/** Контекст правила forbidden-filename-patterns: опции принимает оно и `no-default-export`. */
type FilenamePatternsRuleContext = TSESLint.RuleContext<HygieneMessageId, FilenamePatternsOptions>;

/** Идентификаторы сообщений пяти hygiene-правил с общей таблицей. */
type HygieneMessageId =
  'classSuffixIdentifier' | 'forbiddenFilenamePattern' | 'noDefaultExport' | 'orphanTestFile' | 'requiresCatch';

/** Контекст правила, не принимающего опций. */
type HygieneRuleContext = TSESLint.RuleContext<HygieneMessageId, []>;

/** Пути, для которых default-экспорт законен. */
type NoDefaultExportOption = { ignore?: string[] };

/** Имена строк CSS-классов не должны оканчиваться на Class (похоже на метод) */
const FORBIDDEN_CLASS_SUFFIX_PATTERN = /^[a-z][\dA-Za-z]*Class$/u;

/**
 * Сегменты пути, для которых правило имён файлов не выполняется: `dist/` — вывод сборки стека,
 * `build/` остаётся там, где пакет ещё собирается в прежний каталог.
 */
const IGNORED_FILENAME_PATH_SEGMENTS = new Set(['build', 'dist', 'node_modules']);

const MESSAGES = {
  classSuffixIdentifier:
    'Identifier "{{name}}" must be className or {context}ClassName for CSS class strings — *Class reads like a method name.',
  forbiddenFilenamePattern: 'Filename "{{path}}" matches forbidden pattern "{{pattern}}".',
  noDefaultExport:
    'Default export is banned here — name the binding and list it in the "export { }" block, or add this path to the rule\'s "ignore" list.',
  orphanTestFile:
    'Test "{{path}}" must be named after a module that sits next to its "tests" folder — expected "{{expected}}".',
  requiresCatch:
    'Void-ed promise "{{snippet}}" never handles rejections — add ".catch(...)" or ".then(onFulfilled, onRejected)".',
};

/** Расширения модулей, перебираемые в поиске пары тесту. */
const MODULE_PAIR_EXTENSIONS: readonly string[] = ['.js', '.jsx', '.mjs', '.ts', '.tsx'];

/** Лимит длины фрагмента кода в сообщении об ошибке */
const SNIPPET_MAX_LENGTH = 80;

/** Имя каталога тестов, файлы которого сверяются с модулем рядом. */
const TEST_DIRECTORY_NAME = 'tests';

/** Суффикс файла теста: `widget.test.ts`, `widget.client.test.ts`. */
const TEST_FILENAME_SUFFIX_PATTERN = /\.(?:spec|test)\.[cm]?[jt]sx?$/u;

const forbiddenFilenamePatternsRule: TSESLint.RuleModule<HygieneMessageId, FilenamePatternsOptions> = {
  /**
   * @param context Контекст правила.
   * @returns Посетители узлов.
   */
  create(context) {
    const [{ allow = [], forbid = [], requiresModulePair = false } = {}] = context.options;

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
          // Путь законен по форме; `requiresModulePair` требует, чтобы за именем теста стоял реальный модуль.
          if (requiresModulePair) {
            reportUnpairedTestFile(context, absolutePath, node, relativePath);
          }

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
      description:
        'Forbid file paths matching configured glob patterns (optional allow list, optional module pair for test files).',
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
          requiresModulePair: {
            type: 'boolean',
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

/**
 * Запрет default-экспорта отдельным правилом, а не селектором `no-restricted-syntax`.
 *
 * Список селекторов — одна запись правила, и в flat config побеждает последний совпавший блок целиком:
 * хосту, которому законен один вариант (модуль компонента mote-js — это `export default` с определением,
 * пункт 1.8), приходится глушить и остальные ограничения. Отдельный id делает исключение точечным: `ignore`
 * перечисляет пути, остальной файл остаётся под всеми запретами.
 */
const noDefaultExportRule: TSESLint.RuleModule<HygieneMessageId, [NoDefaultExportOption?]> = {
  /**
   * @param context Контекст правила.
   * @returns Посетители узлов.
   */
  create(context) {
    const [{ ignore = [] } = {}] = context.options;

    return {
      /**
       * @param node Узел объявления default-экспорта.
       * @returns
       */
      ExportDefaultDeclaration(node) {
        const relativePath = posixPathRelativeToCwd(path.resolve(context.physicalFilename), context.cwd);

        if (relativePath === null || isIgnoredFilenamePath(relativePath)) {
          return;
        }

        if (ignore.some((pattern) => isFilenamePatternMatch(pattern, relativePath))) {
          return;
        }

        context.report({ messageId: 'noDefaultExport', node });
      },
    };
  },
  meta: {
    docs: {
      description: 'Disallow `export default` outside the paths listed in `ignore`.',
    },
    messages: MESSAGES,
    schema: [
      {
        additionalProperties: false,
        properties: {
          ignore: {
            items: { type: 'string' },
            type: 'array',
          },
        },
        type: 'object',
      },
    ],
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
    'no-default-export': noDefaultExportRule,
    'void-requires-catch': voidRequiresCatchRule,
  },
};

/**
 * Есть ли в каталоге прод-модуль: файл кода, не сюжет и не объявление типов.
 *
 * @param dir Каталог, который сюита называет своим именем.
 * @returns
 */
function hasProductionModule(dir: string): boolean {
  if (!existsSync(dir)) {
    return false;
  }

  return readdirSync(dir, { withFileTypes: true }).some(
    (entry) =>
      entry.isFile() &&
      /\.[cm]?[jt]sx?$/u.test(entry.name) &&
      !TEST_FILENAME_SUFFIX_PATTERN.test(entry.name) &&
      !entry.name.endsWith('.d.ts'),
  );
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
 * Ищет модуль-пару тесту и сообщает об осиротевшем файле: под `tests/` нет соседнего модуля, чьё имя
 * он носит.
 *
 * @param context Контекст правила.
 * @param absolutePath Абсолютный путь файла теста.
 * @param node Корневой Program.
 * @param relativePath POSIX-путь теста от корня workspace.
 * @returns
 */
function reportUnpairedTestFile(
  context: FilenamePatternsRuleContext,
  absolutePath: string,
  node: TSESTree.Program,
  relativePath: string,
): void {
  const expectedModule = resolveUnpairedTestModule(absolutePath, context.cwd);

  if (expectedModule === null) {
    return;
  }

  context.report({
    data: { expected: expectedModule, path: relativePath },
    messageId: 'orphanTestFile',
    node,
  });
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
 * Схлопывает фрагмент кода в одну строку и ограничивает его длину.
 *
 * @param text Исходный текст узла.
 * @returns Фрагмент для сообщения об ошибке.
 */
function resolveSnippet(text: string): string {
  const singleLine = text.replaceAll(/\s+/gu, ' ').trim();

  return singleLine.length > SNIPPET_MAX_LENGTH ? `${singleLine.slice(0, SNIPPET_MAX_LENGTH)}…` : singleLine;
}

/**
 * Путь ожидаемого модуля для теста без пары либо null, если пара нашлась или проверка не применима.
 *
 * `dir/tests/name.test.ts` требует `dir/name.ts`, `dir/name/index.ts`, а когда каталог назван так же,
 * как тест, — `dir/index.ts`. Точка после имени модуля — аспект, а не новое имя: `styles.plugin.test.ts`
 * остаётся парой `styles.ts`. Сюита, названная именем своего каталога (`dir/tests/dir.test.ts`), покрывает
 * каталог целиком и потому просит не файл, а прод-модули внутри него; barrel на такую сюиту не заводят.
 * Каталог `tests` на уровне корня запуска пар не просит: по конвенции там лежат кросс-сьюты, у которых
 * одного модуля нет.
 *
 * @param absolutePath Абсолютный путь файла теста.
 * @param cwd Корень workspace.
 * @returns Ожидаемый путь относительно корня либо null.
 */
function resolveUnpairedTestModule(absolutePath: string, cwd: string): null | string {
  const fileName = path.basename(absolutePath);

  if (!TEST_FILENAME_SUFFIX_PATTERN.test(fileName)) {
    return null;
  }

  const testDir = path.dirname(absolutePath);

  if (path.basename(testDir) !== TEST_DIRECTORY_NAME) {
    return null;
  }

  const moduleDir = path.dirname(testDir);

  if (moduleDir === path.resolve(cwd)) {
    return null;
  }

  const moduleName = fileName.replace(TEST_FILENAME_SUFFIX_PATTERN, '');
  const parts = moduleName.split('.');

  if (parts[0] === '' || parts.length === 0) {
    return null;
  }

  // Ищем пару от самого длинного имени к короткому: `a.b.test.ts` сначала просит `a.b.ts`, потом `a.ts`.
  for (let taken = parts.length; taken > 0; taken -= 1) {
    const candidateName = parts.slice(0, taken).join('.');
    const candidates = MODULE_PAIR_EXTENSIONS.flatMap((extension) => [
      path.join(moduleDir, `${candidateName}${extension}`),
      path.join(moduleDir, candidateName, `index${extension}`),
    ]);

    if (path.basename(moduleDir) === candidateName) {
      candidates.push(...MODULE_PAIR_EXTENSIONS.map((extension) => path.join(moduleDir, `index${extension}`)));

      if (hasProductionModule(moduleDir)) {
        return null;
      }
    }

    if (candidates.some((candidate) => existsSync(candidate))) {
      return null;
    }
  }

  return posixPathRelativeToCwd(path.join(moduleDir, `${parts[0]}.ts`), cwd);
}

export { hygieneRulesPlugin };
