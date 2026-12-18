import { moteSortPlugin } from '@mote-js/sort-core';
import parser from '@typescript-eslint/parser';
import { RuleTester } from 'eslint';
import { describe, expect, it } from 'vitest';

import { motePlugin } from '../src/plugin.js';

const HYGIENE_RULES = [
  'boolean-flag-naming',
  'forbidden-filename-patterns',
  'no-class-suffix-identifier',
  'void-requires-catch',
];

const ruleTester = new RuleTester({
  languageOptions: {
    ecmaVersion: 'latest',
    parser,
    parserOptions: {
      sourceType: 'module',
    },
  },
  plugins: {
    'mote-sort': moteSortPlugin,
  },
});

describe('mote plugin surface', () => {
  it('hosts the hygiene rules it implements', () => {
    expect(Object.keys(motePlugin.rules ?? {}).sort()).toEqual(HYGIENE_RULES);
  });
});

describe('engine rules under the mote-sort namespace', () => {
  it('declaration-spacing — пустая строка после import', () => {
    ruleTester.run('declaration-spacing', moteSortPlugin.rules['declaration-spacing'] as never, {
      invalid: [
        {
          code: "import x from 'x';\nconst VALUE = 1;",
          errors: [{ messageId: 'blankLineAfterImport' }],
          filename: 'fixture.ts',
          output: "import x from 'x';\n\nconst VALUE = 1;",
        },
      ],
      valid: [
        {
          code: "import x from 'x';\n\nconst VALUE = 1;",
          filename: 'fixture.ts',
        },
      ],
    });
  });

  it('declaration-spacing — export-tail плотнее не делает', () => {
    ruleTester.run('declaration-spacing', moteSortPlugin.rules['declaration-spacing'] as never, {
      invalid: [
        {
          code: "export {\n  a,\n} from './a.js';\nconst VALUE = 1;",
          errors: [{ messageId: 'blankLineAfterImport' }],
          filename: 'fixture.ts',
          output: "export {\n  a,\n} from './a.js';\n\nconst VALUE = 1;",
        },
      ],
      valid: [
        {
          code: "export {\n  a,\n} from './a.js';\nexport { b };\nexport type { c } from './c.js';",
          filename: 'fixture.ts',
        },
      ],
    });
  });

  it('module-order — --fix переставляет лестницу целиком, import остаётся на своём месте', () => {
    ruleTester.run('module-order', moteSortPlugin.rules['module-order'] as never, {
      invalid: [
        {
          code: "import x from 'x';\n\nexport const VALUE = 1;\n\nexport type Value = number;",
          errors: [{ messageId: 'partOrder' }],
          filename: 'fixture.ts',
          output: "import x from 'x';\n\nexport type Value = number;\n\nexport const VALUE = 1;",
        },
      ],
      valid: [],
    });
  });

  it('module-order — --fix оставляет барьер на месте: class не пересекают', () => {
    ruleTester.run('module-order', moteSortPlugin.rules['module-order'] as never, {
      invalid: [
        {
          // Движок не знает, что читает `class`, поэтому объявления не переносятся через него.
          code: 'class Holder {}\n\nconst VALUE = 1;\n\ntype Data = number;\n\nclass Other {}\n\nconst AGAIN = 2;',
          errors: [{ messageId: 'partOrder' }, { messageId: 'alphabet' }],
          filename: 'fixture.ts',
          output: 'class Holder {}\n\ntype Data = number;\n\nconst VALUE = 1;\n\nclass Other {}\n\nconst AGAIN = 2;',
        },
      ],
      valid: [],
    });
  });

  it('module-order — --fix молчит, когда лестница не может удовлетворить зависимость', () => {
    ruleTester.run('module-order', moteSortPlugin.rules['module-order'] as never, {
      invalid: [
        {
          // Чтение, исполняемое сразу: перестановкой рангов конфликт не снять, тело остаётся за человеком.
          code: 'export const LIST = items;\n\nexport const items: number[] = [];',
          errors: [{ messageId: 'dependency' }],
          filename: 'fixture.ts',
          output: null,
        },
      ],
      valid: [
        {
          // Тип называет значение, не читая его: компилятор разбирает это лениво, порядок не требуется.
          code: 'export type Kind = typeof VALUE;\n\nexport const VALUE = 1;',
          filename: 'fixture.ts',
        },
        {
          // Тело исполняется позже оператора: ссылка вверх по файлу законна.
          code: 'const ROUTES = [{ load: () => slug }];\n\nconst slug = 1;',
          filename: 'fixture.ts',
        },
      ],
    });
  });

  it('module-order — --fix оставляет шапку файла наверху', () => {
    ruleTester.run('module-order', moteSortPlugin.rules['module-order'] as never, {
      invalid: [
        {
          // Комментарий над первым оператором читается как шапка модуля: декларация уезжает, он остаётся.
          code: '/** What this file is about. */\n\nconst VALUE = 1;\n\ntype Data = number;',
          errors: [{ messageId: 'partOrder' }],
          filename: 'fixture.ts',
          output: '/** What this file is about. */\n\ntype Data = number;\n\nconst VALUE = 1;',
        },
      ],
      valid: [],
    });
  });

  it('declaration-spacing — --fix вставляет пустую строку и снимает её под JSDoc', () => {
    ruleTester.run('declaration-spacing', moteSortPlugin.rules['declaration-spacing'] as never, {
      invalid: [
        {
          code: 'const A = {\n  x: 1,\n};\nconst B = 2;',
          errors: [{ messageId: 'blankLine' }],
          filename: 'fixture.ts',
          output: 'const A = {\n  x: 1,\n};\n\nconst B = 2;',
        },
        {
          code: '/** Doc. */\n\nconst A = 1;',
          errors: [{ messageId: 'commentTight' }],
          filename: 'fixture.ts',
          output: '/** Doc. */\nconst A = 1;',
        },
      ],
      valid: [],
    });
  });

  it('module-order — function после types', () => {
    ruleTester.run('module-order', moteSortPlugin.rules['module-order'] as never, {
      invalid: [
        {
          code: 'function foo() {}\n\ntype Foo = { x: number };',
          errors: [{ messageId: 'partOrder' }],
          filename: 'fixture.ts',
          output: 'type Foo = { x: number };\n\nfunction foo() {}',
        },
      ],
      valid: [
        {
          code: 'type Foo = { x: number };\n\nfunction foo() {}',
          filename: 'fixture.ts',
        },
        {
          code: [
            'const demoRule = {',
            '  create() {',
            '    return {',
            '      Program() {',
            '        helper();',
            '      },',
            '    };',
            '  },',
            "  meta: { type: 'problem', schema: [] },",
            '};',
            'const demoPlugin = { rules: { demo: demoRule } };',
            'function helper() {}',
            'export default demoPlugin;',
          ].join('\n'),
          filename: 'eslint-plugin-fixture.js',
        },
      ],
    });
  });

  it('module-order — export function поднимается так же, как function', () => {
    ruleTester.run('module-order', moteSortPlugin.rules['module-order'] as never, {
      invalid: [
        {
          // Тело функции читает позже, чем оценён сам оператор: остаётся одна лестница — и она поднимает const над function.
          code: "export function usesConst(): string {return VALUE;}\n\nexport const VALUE = 'x';",
          errors: [{ messageId: 'partOrder' }],
          filename: 'fixture.ts',
          output: "export const VALUE = 'x';\n\nexport function usesConst(): string {return VALUE;}",
        },
      ],
      valid: [
        {
          code: "export function draftOf(): string {return formFrom();}\n\nexport function formFrom(): string {return '';}",
          filename: 'fixture.ts',
        },
      ],
    });
  });
});
