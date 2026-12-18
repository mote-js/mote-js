import { hygieneRulesPlugin } from './rules/hygiene/index.js';
import { ESLINT_PLUGIN_NAME, ESLINT_PLUGIN_VERSION } from './version.js';

import type { ESLint } from 'eslint';

/**
 * `mote/*` — the rules this package implements itself. The ordering rules are not
 * hosted here: they stay under `mote-sort/*` with the engine that ships them, so the
 * namespace in a config says which package owns the behaviour behind the rule.
 *
 * The bridge runs through `unknown` because the rules walk `TSESTree` nodes while
 * ESLint's own `RuleDefinition` describes estree; the two type worlds never meet.
 */
const motePlugin: ESLint.Plugin = {
  meta: {
    name: ESLINT_PLUGIN_NAME,
    version: ESLINT_PLUGIN_VERSION,
  },
  rules: (hygieneRulesPlugin as unknown as ESLint.Plugin).rules,
};

export { motePlugin };
