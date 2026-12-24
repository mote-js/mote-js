import { RuleTester } from 'eslint';
import { describe, it } from 'vitest';

import { motePlugin } from '../../../plugin.js';

/** Дефолт стека: тест законен только как `<каталог модуля>/tests/<имя модуля>.test.ts` и требует пары. */
const STRICT_TEST_OPTIONS = [
  {
    allow: ['**/tests/*.test.ts'],
    forbid: ['**/*.spec.ts', '**/*.test.ts'],
    requiresModulePair: true,
  },
];

const ruleTester = new RuleTester({
  languageOptions: {
    ecmaVersion: 'latest',
  },
  plugins: {
    mote: motePlugin,
  },
});

describe('mote hygiene rules', () => {
  it('forbidden-filename-patterns', () => {
    ruleTester.run('forbidden-filename-patterns', motePlugin.rules?.['forbidden-filename-patterns'] as never, {
      invalid: [
        {
          code: 'export {};',
          errors: [{ messageId: 'forbiddenFilenamePattern' }],
          filename: 'src/version.test.ts',
          options: [{ allow: ['**/tests/*.test.ts'], forbid: ['**/*.spec.ts', '**/*.test.ts'] }],
        },
        // Форма правильная, но модуля с таким именем рядом нет: тест осиротел после переименования.
        {
          code: 'export {};',
          errors: [
            {
              data: { expected: 'src/renamed-module.ts', path: 'src/tests/renamed-module.test.ts' },
              messageId: 'orphanTestFile',
            },
          ],
          filename: 'src/tests/renamed-module.test.ts',
          options: STRICT_TEST_OPTIONS,
        },
        // Имя каталога вместо имени модуля допустимо только там, где каталог держит прод-файлы:
        // в `src/rules` лежат одни подкаталоги, и сюита обязана назваться модулем.
        {
          code: 'export {};',
          errors: [
            {
              data: { expected: 'src/rules/rules.ts', path: 'src/rules/tests/rules.test.ts' },
              messageId: 'orphanTestFile',
            },
          ],
          filename: 'src/rules/tests/rules.test.ts',
          options: STRICT_TEST_OPTIONS,
        },
      ],
      // Пути берутся из реального дерева пакета: правило смотрит на файловую систему, и эти случаи
      // проверяют ровно то, чем пакет живёт. Формы пары — модуль рядом, модуль-каталог
      // (`src/rules/hygiene/index.ts`), каталог с тем же именем (`src/rules/template/index.ts`) и то же
      // имя без barrel, но с прод-файлами внутри (`src/template`).
      valid: [
        { code: 'export {};', filename: 'src/tests/version.test.ts', options: STRICT_TEST_OPTIONS },
        { code: 'export {};', filename: 'src/rules/template/tests/template.test.ts', options: STRICT_TEST_OPTIONS },
        { code: 'export {};', filename: 'src/rules/tests/hygiene.test.ts', options: STRICT_TEST_OPTIONS },
        // Сюита имени своего каталога покрывает каталог целиком: `src/template` без barrel легальна,
        // потому что внутри есть прод-модули.
        { code: 'export {};', filename: 'src/template/tests/template.test.ts', options: STRICT_TEST_OPTIONS },
        // Точка после имени модуля — аспект сюиты: пара остаётся за `src/rules/hygiene/index.ts`.
        {
          code: 'export {};',
          filename: 'src/rules/tests/hygiene.messages.test.ts',
          options: STRICT_TEST_OPTIONS,
        },
        // Корень запуска — место кросс-сьютов: пары у них нет и по конвенции не требуется.
        { code: 'export {};', filename: 'tests/cross-cutting.test.ts', options: STRICT_TEST_OPTIONS },
        // Без `requiresModulePair` файловую систему правило не трогает.
        {
          code: 'export {};',
          filename: 'src/tests/renamed-module.test.ts',
          options: [{ allow: ['**/tests/*.test.ts'], forbid: ['**/*.spec.ts', '**/*.test.ts'] }],
        },
      ],
    });
  });

  it('no-default-export', () => {
    ruleTester.run('no-default-export', motePlugin.rules?.['no-default-export'] as never, {
      invalid: [
        {
          code: 'export default { props: {} };',
          errors: [{ messageId: 'noDefaultExport' }],
          filename: 'src/pages/recipe-card/index.ts',
        },
      ],
      valid: [
        { code: 'const card = { props: {} };\nexport { card };', filename: 'src/pages/recipe-card/index.ts' },
        // `ignore` снимает запрет с точечных путей, а не со всего файла.
        {
          code: 'export default { props: {} };',
          filename: 'src/pages/recipe-card/index.client.ts',
          options: [{ ignore: ['**/*.client.ts'] }],
        },
      ],
    });
  });

  it('void-requires-catch', () => {
    ruleTester.run('void-requires-catch', motePlugin.rules?.['void-requires-catch'] as never, {
      invalid: [
        {
          code: 'void initialize();',
          errors: [{ messageId: 'requiresCatch' }],
        },
      ],
      valid: [{ code: 'void loadApp().catch(reportError);' }],
    });
  });
});
