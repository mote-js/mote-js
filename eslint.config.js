// Линтер-стек mote-js перенесён из `site-platform`: почти весь набор ограничений доезжает как есть,
// потому что живёт в общем `@mote-js/conventions`, а не в этом файле. Сюда попадает только то, что у
// mote-js своё: вместо свелта — компоненты `.client.ts`, тесты лежат в `packages/*/tests`, обёрток `+page` нет.
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRecommendedEslintStack } from '@mote-js/conventions/eslint';
import { includeIgnoreFile } from 'eslint/config';
import ts from 'typescript-eslint';

const gitignorePath = resolve(process.cwd(), '.gitignore');

const isCI =
  process.env.CI === 'true' ||
  (process.env.npm_lifecycle_event ?? '').includes('build') ||
  (process.env.npm_lifecycle_event ?? '').includes('lint');

/** @type {import('eslint').Linter.Config[]} */
export default [
  ...(existsSync(gitignorePath) ? [includeIgnoreFile(gitignorePath, { gitignoreResolution: true })] : []),
  {
    ignores: ['**/dist/**', 'packages/*/dist/**', '**/*.min.*', 'tmp/**'],
  },

  // Гигиена и тип-проверки — из общего стека. Порядок атрибутов в разметке задаёт не этот линтер
  // (фреймворк-специфичная сортировка живёт в сортировщике, capabilities ниже).
  ...createRecommendedEslintStack({
    capabilities: { hygiene: 'recommended' },
    isCI,
    messagesLocale: 'ru',
    rules: {
      // Словарь ответов рамки — это `Response`: редирект, 401 и 404 loader бросает тем же объектом,
      // который вернул бы (server/handler.ts). `only-throw-error` ждёт Error и на этом контракте спотыкается.
      '@typescript-eslint/only-throw-error': ['error', { allow: ['Response'] }],
      'mote-sort/declaration-spacing': 'error',
      'mote-sort/module-order': 'error',
    },
  }),

  // Модуль компонента — это объект по конвенции `export default { props, ... }` (1.8). Общий стек запрещает
  // default-экспорт в чистых `.ts`, поэтому для `*.client.ts` снимаем именно это ограничение.
  {
    files: ['**/*.client.ts'],
    rules: {
      'no-restricted-syntax': 'off',
    },
  },

  // Тесты mote-js живут в `packages/*/tests/**/*.test.ts`: общее исключение `tests/**` их не накрывает,
  // поэтому расширяем allow до `**/tests/**`, не отключая сам запрет `.spec.ts` вне тестовых папок.
  {
    files: ['**/*.test.ts'],
    rules: {
      'mote/forbidden-filename-patterns': [
        'error',
        {
          allow: ['**/tests/**', '**/__tests__/**'],
          forbid: ['**/*.spec.ts', '**/*.test.ts'],
        },
      ],
    },
  },

  // Тулинг репо (`packages/tooling`) исполняется Node'ом вне проекта `tsc`: тип-осознанные
  // проверки там только мешают. Конфиги и `bin/*.js` уже снимает общий стек.
  {
    files: ['packages/tooling/**/*.js'],
    ...ts.configs.disableTypeChecked,
  },
];
