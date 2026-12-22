import { type MessagesLocale, UPPER_CAMEL_EXPORT_ID } from '@mote-js/sort-core';

/**
 * Values the stack hands to the rules it turns on. A parameter of a single rule is
 * not a convention — a convention is the choice of plugins, values and severities —
 * so this bag is input of the composer, never a channel into a rule's behaviour.
 */
type MoteLintValues = {
  /** Rank `function` declarations below top-level executable code. */
  isExecutableAfterFunctions?: boolean;
  /** Rank `const name = call()` above other camelCase data. */
  isFactoryRankedBeforeDerivedCamelCase?: boolean;
  /** Allow a `const` to sit below a load-time `throw` guard that establishes its value. */
  isThrowGuardLazyConstEnabled?: boolean;
  /** Canon id the ordering engine resolves for `code-sort/module-order`. */
  moduleRanks: string;
};

const DEFAULT_VALUES = {
  isExecutableAfterFunctions: true,
  isFactoryRankedBeforeDerivedCamelCase: true,
  moduleRanks: UPPER_CAMEL_EXPORT_ID,
} satisfies MoteLintValues;

/** A value the stack did not pick must not reach the rule schema as an explicit `undefined`. */
function pickDefined(values: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined));
}

/**
 * The engine reads its values as rule options and through nothing else, so the
 * composition step ends here: pick the canon, state the ranking allowances, say
 * which language the reports use.
 */
function buildEngineRuleOptions(values: MoteLintValues, messagesLocale: MessagesLocale): Record<string, unknown> {
  return pickDefined({
    isExecutableAfterFunctions: values.isExecutableAfterFunctions,
    isFactoryRankedBeforeDerivedCamelCase: values.isFactoryRankedBeforeDerivedCamelCase,
    isThrowGuardLazyConstEnabled: values.isThrowGuardLazyConstEnabled,
    messagesLocale,
    moduleRanks: values.moduleRanks,
  });
}

export type { MoteLintValues };
export { buildEngineRuleOptions, DEFAULT_VALUES };
