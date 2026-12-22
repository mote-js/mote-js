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
  /** Glob of mote-js template files the template attribute block covers. */
  templateFiles?: string;
};

export type { CreateMoteEslintStackOptions, MoteLintCapabilities };
