import { type MessagesLocale, moteSortPlugin, type SortRuleOptions, UPPER_CAMEL_EXPORT_ID } from '@mote-js/sort-core';

import { motePlugin } from './plugin.js';

import type { Linter } from 'eslint';
import type { CreateMoteEslintStackOptions, MoteLintValues } from './types/mote-lint-values.js';

/** The ordering rules keep the namespace of the package that ships them. */
const DECLARATION_SPACING_RULE = 'mote-sort/declaration-spacing';

const DEFAULT_IGNORES = ['**/.*', '**/.*/**', '**/*.generated.js', '**/*.generated.ts', 'vendor/**'];

const DEFAULT_VALUES = {
  isExecutableAfterFunctions: true,
  isFactoryRankedBeforeDerivedCamelCase: true,
  moduleRanks: UPPER_CAMEL_EXPORT_ID,
} satisfies MoteLintValues;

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

const MODULE_ORDER_RULE = 'mote-sort/module-order';

const RULE_OFF = new Set<unknown>(['0', 0, 'off']);

function mergeRuleOptions(
  entry: Linter.RuleEntry | undefined,
  ruleOptions: Record<string, unknown>,
): Linter.RuleEntry | undefined {
  if (entry === undefined) {
    return undefined;
  }
  if (typeof entry === 'string' || typeof entry === 'number') {
    if (RULE_OFF.has(entry)) {
      return entry;
    }
    return ['error', ruleOptions];
  }
  if (Array.isArray(entry)) {
    const [severity, opts = {}] = entry as [unknown, Record<string, unknown>?];
    if (RULE_OFF.has(severity)) {
      return entry;
    }
    return [severity, { ...ruleOptions, ...opts }] as Linter.RuleEntry;
  }
  return entry;
}

function assignMergedRule(
  rules: Record<string, Linter.RuleEntry>,
  ruleId: string,
  ruleOptions: Record<string, unknown>,
): void {
  const merged = mergeRuleOptions(rules[ruleId], ruleOptions);
  if (merged !== undefined) {
    rules[ruleId] = merged;
  }
}

function isRuleOn(rules: Record<string, Linter.RuleEntry>, id: string): boolean {
  const entry = rules[id];
  if (entry === undefined) {
    return false;
  }
  if (typeof entry === 'string' || typeof entry === 'number') {
    return !RULE_OFF.has(entry);
  }
  if (Array.isArray(entry)) {
    return !RULE_OFF.has(entry[0]);
  }
  return true;
}

function buildConflictRules(inputRules: Record<string, Linter.RuleEntry>): Record<string, 'off'> {
  const conflicts: Record<string, 'off'> = {};
  if (isRuleOn(inputRules, MODULE_ORDER_RULE)) {
    conflicts['perfectionist/sort-modules'] = 'off';
    conflicts['perfectionist/sort-variable-declarations'] = 'off';
    // sort-exports — порядок export-деклараций в файле (конфликт с exportClause); sort-named-exports — спецификаторы в export { } (не трогаем здесь).
    conflicts['perfectionist/sort-exports'] = 'off';
  }
  return conflicts;
}

/** A value the stack did not pick must not reach the rule schema as an explicit `undefined`. */
function pickDefined(values: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined));
}

/**
 * The engine reads its values as rule options and through nothing else, so the
 * composition step ends here: pick the canon, state the ranking allowances, say
 * which language the reports use.
 */
function buildEngineRuleOptions(values: MoteLintValues, messagesLocale: MessagesLocale): SortRuleOptions {
  return pickDefined({
    isExecutableAfterFunctions: values.isExecutableAfterFunctions,
    isFactoryRankedBeforeDerivedCamelCase: values.isFactoryRankedBeforeDerivedCamelCase,
    isThrowGuardLazyConstEnabled: values.isThrowGuardLazyConstEnabled,
    messagesLocale,
    moduleRanks: values.moduleRanks,
  });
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

function createMoteEslintStack(options: CreateMoteEslintStackOptions = {}): Linter.Config[] {
  const values: MoteLintValues = {
    ...DEFAULT_VALUES,
    ...options.values,
  };
  const inputRules = { ...options.rules };
  mergeHygieneRules(inputRules, options.capabilities);
  const messagesLocale = options.messagesLocale ?? 'en';
  const engineRuleOptions = buildEngineRuleOptions(values, messagesLocale);

  const configs: Linter.Config[] = [
    {
      plugins: {
        mote: motePlugin,
        'mote-sort': moteSortPlugin,
      },
    },
  ];

  const mergedRules: Record<string, Linter.RuleEntry> = { ...inputRules };

  assignMergedRule(mergedRules, MODULE_ORDER_RULE, engineRuleOptions);
  assignMergedRule(mergedRules, DECLARATION_SPACING_RULE, { messagesLocale });

  Object.assign(mergedRules, buildConflictRules(mergedRules));

  const fileGlobs = ['**/*.js', '**/*.mjs', '**/*.cjs', '**/*.ts', '**/*.tsx'];

  const ignores = [...DEFAULT_IGNORES, ...(options.ignoreGlobs ?? [])];

  configs.push({
    files: fileGlobs,
    ignores,
    languageOptions: {
      ecmaVersion: 'latest',
    },
    rules: mergedRules,
  });

  return configs;
}

export type {
  CreateMoteEslintStackOptions,
  MoteLintCapabilities,
  MoteLintValues,
} from './types/mote-lint-values.js';
export { createMoteEslintStack };
