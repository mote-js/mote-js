import { motePlugin } from './plugin.js';

import type { Linter } from 'eslint';
import type { CreateMoteEslintStackOptions } from './types/mote-lint-values.js';

const DEFAULT_IGNORES = ['**/.*', '**/.*/**', '**/*.generated.js', '**/*.generated.ts', 'vendor/**'];

const HYGIENE_RECOMMENDED_RULES: Record<string, Linter.RuleEntry> = {
  'mote/boolean-flag-naming': 'error',
  'mote/forbidden-filename-patterns': [
    'error',
    {
      allow: ['**/__tests__/**', 'tests/**'],
      forbid: ['**/*.spec.ts', '**/*.test.ts'],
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

  return [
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
