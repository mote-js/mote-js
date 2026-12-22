import type { Linter } from 'eslint';

/** Layers the stack can be asked to own; each one is a choice, not a rule parameter. */
type MoteLintCapabilities = {
  hasLayoutRules?: boolean;
  hasTemplateAttributeRules?: boolean;
  hygiene?: 'recommended' | boolean;
};

type CreateMoteEslintStackOptions = {
  capabilities?: MoteLintCapabilities;
  /** Globs excluded from the stack layers, on top of its own defaults. */
  ignoreGlobs?: string[];
  rules?: Record<string, Linter.RuleEntry>;
};

export type { CreateMoteEslintStackOptions, MoteLintCapabilities };
