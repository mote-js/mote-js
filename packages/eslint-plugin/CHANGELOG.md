# Changelog

All notable changes to `@mote-js/eslint-plugin` are documented here. The format follows Keep a Changelog,
and the versions follow Semantic Versioning.

## [0.4.0] - 2026-12-22

### Added

- Template layer: `moteJsTemplateParser` — the mote-js template AST parser (htmlparser2
  `Tokenizer`, span-accurate) — and its AST types (`MoteJsProgram`, `MoteJsElement`, …) ship
  from this package, as does the boolean attribute dictionary (`BOOLEAN_SORT_ATTRIBUTE_PATTERN`):
  the shared vocabulary of the template rules.
- `mote/template-boolean-shorthand` rule: boolean attributes must use the shorthand form —
  `="true"` and `=""` are reported with a fix to the bare name, any other static value is
  reported without one (HTML presence means true; binding or removal is a human decision),
  and reactive bindings (`disabled="{done}"`) stay untouched.
- `mote/template-attribute-case` rule: attribute names on non-foreign tags must be kebab-case —
  a camelCase name is reported with a fix to the kebab spelling (`isPrimary` → `is-primary`),
  mirroring the template compiler's `E_CAMEL_CASE_ATTRIBUTE`; foreign contexts (`<svg viewBox>`,
  `<math>`) keep their own spelling and are skipped.
- `createMoteEslintStack` layers the template parser over `**/*.html` (glob option
  `templateFiles`) and enables `mote/template-attribute-case` and `mote/template-boolean-shorthand`
  at `error` when the `hasTemplateAttributeRules` capability is on; the block switches type-aware
  rules off the way the framework stacks do, markdown fences excluded.

### Changed

- New dependency `htmlparser2` and new peer `typescript-eslint` — the stack factory reads
  `ts.configs.disableTypeChecked` from it.

## [0.3.0] - 2026-12-22

### Changed

- The package is hygiene-only. The ordering rules moved to the external sorter
  `eslint-plugin-code-sort` under the `code-sort/*` namespace.
- `createMoteEslintStack` registers the `mote` plugin only and no longer accepts
  `messagesLocale` or `values` — ordering options are handed to the sorter by
  `createRecommendedEslintStack` from `@mote-js/conventions`.
- `MoteLintValues` moved to `@mote-js/conventions`; this package exports
  `MoteLintCapabilities` and `CreateMoteEslintStackOptions` instead.

### Removed

- `mote-sort/*` rule registration and the `@mote-js/sort-core` dependency.

## [0.2.0] - 2026-12-18

### Added

- First published release.
- `mote/*` hygiene rules: `boolean-flag-naming` (type-aware `is*` / `has*` / native-prop check),
  `forbidden-filename-patterns` (glob-based filename ban), `no-class-suffix-identifier` (BEM `className`
  not `class`), `void-requires-catch` (fire-and-forget promises must handle rejections).
- `createMoteEslintStack` — a flat-config factory that registers `mote` and `mote-sort` plugins,
  wires `mote-sort/module-order` and `mote-sort/declaration-spacing` from `@mote-js/sort-core`, merges
  the four `mote/*` hygiene rules honouring the `capabilities` switch, and returns a `Linter.Config[]`
  ready to spread into a consumer's ESLint flat config.
- `motePlugin` — the ESLint plugin object under the `mote` namespace, exposing the four hygiene rules
  for consumers who assemble their own stack.
