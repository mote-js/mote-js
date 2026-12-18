import type { MessagesLocale } from '@mote-js/sort-core';
import type { Linter } from 'eslint';

/** Layers the stack can be asked to own; each one is a choice, not a rule parameter. */
type MoteLintCapabilities = {
  hasLayoutRules?: boolean;
  hasTemplateAttributeRules?: boolean;
  hygiene?: 'recommended' | boolean;
};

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
  /** Canon id the ordering engine resolves for `mote-sort/module-order`. */
  moduleRanks: string;
};

type CreateMoteEslintStackOptions = {
  capabilities?: MoteLintCapabilities;
  /** Globs excluded from the stack layers, on top of its own defaults. */
  ignoreGlobs?: string[];
  messagesLocale?: MessagesLocale;
  rules?: Record<string, Linter.RuleEntry>;
  /** Values forwarded into the rule options the stack writes. */
  values?: Partial<MoteLintValues>;
};

export type { CreateMoteEslintStackOptions, MoteLintCapabilities, MoteLintValues };
