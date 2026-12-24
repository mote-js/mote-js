import { buildEngineRuleOptions, DEFAULT_VALUES } from './mote-lint-values.js';

import type { MessagesLocale } from '@mote-js/sort-core';
import type { Linter } from 'eslint';
import type { MoteLintValues } from './mote-lint-values.js';

/** The ordering rules keep the namespace of the sorter that ships them. */
const DECLARATION_SPACING_RULE = 'code-sort/declaration-spacing';

const MODULE_ORDER_RULE = 'code-sort/module-order';

const RULE_OFF = new Set<unknown>(['0', 0, 'off']);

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

/**
 * Hands the composer's values to the sorter rules: the engine reads its canon and
 * ranking allowances as rule options, the spacing rule only the report language.
 */
function mergeOrderingRules(
  rules: Record<string, Linter.RuleEntry>,
  values: Partial<MoteLintValues> | undefined,
  messagesLocale: MessagesLocale,
): void {
  const merged: MoteLintValues = { ...DEFAULT_VALUES, ...values };

  assignMergedRule(rules, MODULE_ORDER_RULE, buildEngineRuleOptions(merged, messagesLocale));
  assignMergedRule(rules, DECLARATION_SPACING_RULE, { messagesLocale });

  Object.assign(rules, buildConflictRules(rules));
}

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
    // A rule named by severity alone is the host choosing that severity, so the merge keeps it and adds the
    // options; substituting the stack's own default here would swallow `warn` and leave only `off` working.
    return [entry, ruleOptions] as Linter.RuleEntry;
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

export { DECLARATION_SPACING_RULE, MODULE_ORDER_RULE, mergeOrderingRules };
