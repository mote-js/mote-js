import { hygieneRulesPlugin } from './rules/hygiene/index.js';
import { templateRulesPlugin } from './rules/template/index.js';
import { ESLINT_PLUGIN_NAME, ESLINT_PLUGIN_VERSION } from './version.js';

import type { ESLint } from 'eslint';

/**
 * `mote/*` — the rules this package implements itself. The ordering rules are not
 * hosted here: they live in the external sorter `eslint-plugin-code-sort` under
 * `code-sort/*`, which consumes the `@mote-js/sort-core` engine, so the namespace
 * in a config says which package owns the behaviour behind the rule.
 *
 * The bridge runs through `unknown` because the hygiene rules walk `TSESTree` nodes and the
 * template rules walk the mote-js template AST, while ESLint's own `RuleDefinition` describes
 * estree; the type worlds never meet.
 */
const motePlugin: ESLint.Plugin = {
  meta: {
    name: ESLINT_PLUGIN_NAME,
    version: ESLINT_PLUGIN_VERSION,
  },
  rules: {
    ...(hygieneRulesPlugin as unknown as ESLint.Plugin).rules,
    ...(templateRulesPlugin as unknown as ESLint.Plugin).rules,
  },
};

export { motePlugin };
