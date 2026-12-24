import ts from 'typescript-eslint';

import { motePlugin } from './plugin.js';
import { moteJsTemplateParser } from './template/parser.js';

import type { Linter } from 'eslint';
import type { CreateMoteEslintStackOptions } from './types/mote-lint-values.js';

const DEFAULT_IGNORES = ['**/.*', '**/.*/**', '**/*.generated.js', '**/*.generated.ts', 'vendor/**'];

const HYGIENE_RECOMMENDED_RULES: Record<string, Linter.RuleEntry> = {
  'mote/boolean-flag-naming': 'error',
  // One template for a suite: `<module dir>/tests/<module>.test.ts`. `allow` grants that shape only — a
  // nested `tests/<area>/x.test.ts` and a suite sitting beside its module both fall back into `forbid` —
  // while `requiresModulePair` makes the name mean something: the file has to carry the name of a module
  // that really lies next to its `tests` folder, so a renamed module drags its suite after it instead of
  // leaving an orphan behind.
  'mote/forbidden-filename-patterns': [
    'error',
    {
      allow: ['**/tests/*.test.ts'],
      forbid: ['**/*.spec.ts', '**/*.test.ts'],
      requiresModulePair: true,
    },
  ],
  'mote/no-class-suffix-identifier': 'error',
  'mote/void-requires-catch': 'error',
};

function createMoteEslintStack(options: CreateMoteEslintStackOptions = {}): Linter.Config[] {
  const inputRules = { ...options.rules };
  mergeHygieneRules(inputRules, options.capabilities);

  const fileGlobs = ['**/*.js', '**/*.mjs', '**/*.cjs', '**/*.ts', '**/*.tsx'];

  const ignores = [...DEFAULT_IGNORES, ...(options.ignoreGlobs ?? [])];

  const configs: Linter.Config[] = [
    {
      plugins: {
        mote: motePlugin,
      },
    },
    {
      files: fileGlobs,
      ignores,
      languageOptions: {
        ecmaVersion: 'latest',
      },
      rules: inputRules,
    },
  ];

  if (options.capabilities?.hasTemplateAttributeRules) {
    configs.push(createTemplateBlock(options.templateFiles ?? '**/*.html'));
  }

  return configs;
}

/**
 * Template layer: the mote-js parser yields a template AST with no TypeScript program, so the
 * type-aware rules of a global `strictTypeChecked` cannot run on a template file and crash in
 * `getParserServices`. `consistent-type-imports` is NOT in `disableTypeChecked`
 * (typescript-eslint categorises it as stylistic), so it is turned off here explicitly. Markdown
 * code fences stay illustrative and are skipped.
 *
 * @param templateFiles Glob of the mote-js template files the block covers.
 * @returns Config for the template layer.
 */
function createTemplateBlock(templateFiles: string): Linter.Config {
  return {
    ...ts.configs.disableTypeChecked,
    files: [templateFiles],
    ignores: ['**/*.md/**'],
    languageOptions: {
      parser: moteJsTemplateParser,
    },
    rules: {
      ...ts.configs.disableTypeChecked.rules,
      '@typescript-eslint/consistent-type-imports': 'off',
      'mote/template-attribute-case': 'error',
      'mote/template-boolean-shorthand': 'error',
    },
  };
}

function mergeHygieneRules(
  rules: Record<string, Linter.RuleEntry>,
  capabilities: CreateMoteEslintStackOptions['capabilities'],
): void {
  const hygiene = capabilities?.hygiene;
  if (hygiene === 'recommended' || hygiene === true) {
    Object.assign(rules, HYGIENE_RECOMMENDED_RULES);
  }
}

export type { CreateMoteEslintStackOptions, MoteLintCapabilities } from './types/mote-lint-values.js';
export { createMoteEslintStack };
