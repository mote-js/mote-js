# Changelog

All notable changes to `@mote-js/sort-core` are documented here. The format follows Keep a Changelog,
and the versions follow Semantic Versioning.

## [0.2.1] - 2026-12-24

### Changed

- The package builds into `dist/`, the folder the rest of the family publishes, and `exports` moves with it: the
  specifier a consumer writes is untouched, only the resolved path changes.
- The suite moves from `tests/` into `src/**/tests/`, each file named after the module whose folder sits beside
  it. `files` still ships `src` — the sourcemaps of `dist/` point into it — and now excludes `!src/**/tests/**`,
  so relocated tests stay out of a consumer's install; `tsconfig.build.json` excludes them from emission.

## [0.2.0] - 2026-12-18

### Added

- Both rules now carry fixes, so `eslint --fix` is the primary tool for the ladder (see "Fixes" in the
  README).
  - `module-order` is `fixable: 'code'`: the first violation of a body reports one whole-body fix that
    permutes declaration blocks (a statement plus the comments written above it) while the whitespace
    between them keeps its shape. The fix is withheld when a gap holds code, when fewer than two blocks
    may move, when an unranked statement blocks the body, or when the proposal would report no fewer
    violations than the file does.
  - `declaration-spacing` honours its `fixable: 'whitespace'`: the blank line of a multiline
    declaration, the one after the import block, and the line under a JSDoc are edited rather than
    only asked for.
- `isOrderFixEnabled` and `isSpacingRuleEnabled` in `SortRuleOptions` — engine-internal switches that
  keep the module-level fix off a nested body and leave blank-line reports to `declaration-spacing`.
  Neither is part of the rule schema.
- `SORT_RULE_PROPERTIES` — the option keys the engine reads, as a JSON-schema property map, so a rule
  layered on top of the engine widens the list with its own key instead of allowing anything.

### Changed

- **Breaking:** the engine's rules are published as the `mote-sort` namespace — `mote-sort/module-order`
  and `mote-sort/declaration-spacing`. The exported plugin is `moteSortPlugin` and hosts both rules, so a
  host no longer re-registers the spacing rule under a namespace of its own.
- **Breaking:** nothing is read from `settings` any more. `moduleRanks`, `isExecutableAfterFunctions`,
  `isFactoryRankedBeforeDerivedCamelCase`, `isThrowGuardLazyConstEnabled` and `messagesLocale` arrive as
  rule options, and the schema rejects a key the rule does not declare.
- **Breaking:** `scriptOrderPlugin` is gone in favour of `moteSortPlugin`; `CheckScopeOptions` is
  `SortRuleOptions`; `upperCamelExportProfile` and the `Conventions*` settings types are removed — they
  described the composing package, not the engine. `UPPER_CAMEL_EXPORT_ID` now travels with the canon.
- `meta.name` and `meta.version` state the real package identity instead of a foreign plugin name and a
  version that never shipped.
- `checkBlankLines(statements, context, isFixable)` takes the fix switch as its third argument; a rule
  built on the primitive keeps calling it with two and stays report-only.

## [0.1.0] - 2026-12-17

### Added

- `createScriptOrderEngine(modes, { defaultMode })` — builds a `module-order` rule from injected
  `ScriptOrderModeDef` descriptors. The engine ships one canon of its own, `upper-camel-export`;
  every other ranking arrives from the consumer.
- `declarationSpacingRule` — blank lines around multiline declarations, after the import block and
  under a JSDoc comment.
- Engine primitives for rule authors: `checkProgram`, `checkScope`, `checkBlankLines`,
  `collectImportSources`, `resolveModeDef`, `scriptOrderPlugin`, `ORDER_MESSAGES`,
  `UPPER_CAMEL_EXPORT_DEF`, `upperCamelExportProfile`.
- Message bundles behind `getMessages`/`resolveLocale`: English is the default report text, and
  `messagesLocale: 'ru'` (rule option or `settings.conventions`) switches reports to Russian.
