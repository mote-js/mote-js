/** Engine face of the package: the plugin a host registers as `mote-sort`. */

import {
  createScriptOrderEngine,
  UPPER_CAMEL_EXPORT_DEF,
  UPPER_CAMEL_EXPORT_ID,
} from './internal/script-order-core.js';
import { declarationSpacingRule } from './rules/declaration-spacing.js';

import type { SortCorePlugin } from './internal/script-order-types.js';

/**
 * `mote-sort/module-order` ranks declarations against the neutral canon, and
 * `mote-sort/declaration-spacing` owns the blank lines around them. A host picks the
 * key in its own `plugins` block — the namespace is a convention the README states,
 * while `meta.name` records which package shipped the rules.
 */
const engine = createScriptOrderEngine({ [UPPER_CAMEL_EXPORT_ID]: UPPER_CAMEL_EXPORT_DEF });

// The bridge through `unknown` is the price of one rule set serving two type worlds:
// the engine walks `TSESTree` nodes, while ESLint's own `RuleModule` describes estree.
const moteSortPlugin = {
  ...engine,
  rules: { 'declaration-spacing': declarationSpacingRule, ...engine.rules },
} as unknown as SortCorePlugin;

export { moteSortPlugin };
