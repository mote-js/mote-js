# Changelog

All notable changes to `@mote-js/eslint-plugin` are documented here. The format follows Keep a Changelog,
and the versions follow Semantic Versioning.

## [0.3.0] - Unreleased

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
