# Changelog

All notable changes to `@mote-js/stylelint-plugin` are documented here. The format follows Keep a Changelog,
and the versions follow Semantic Versioning.

## [0.2.1] - 2026-12-24

### Changed

- The package builds into `dist/`, the folder the rest of the family publishes: `exports` (`.` and
  `./create-config`) and `files` move with it, so the specifiers a consumer writes stay unchanged.
- `createMoteCssStylelintConfig` excludes generated folders by shape — `**/build/**` and `**/dist/**` — in place
  of the two paths of the repository that authored the defaults, which never matched a host's own output.
- The suite moves from `tests/` into `src/**/tests/`, each file named after the module whose folder sits beside
  it. `files` ships `dist` alone, so the relocation leaves the published tarball unchanged.

## [0.2.0] - 2026-12-18

### Added

- First published release.
- `mote-css/*` Stylelint rules: `block-matches-component` (BEM block name derived from the component
  folder), `block-vars-cssdoc` (each `--<block>-*` token documented in the block cssdoc),
  `no-block-as-element` (a node must not carry both a block and an element class of the same block),
  `no-block-var-declarations` (block-prefixed custom properties are consumed, not declared),
  `no-foreign-block-selectors` (selectors must not reference BEM blocks from other component files),
  `no-nested-global-attribute-selectors` (avoid reversed-order selectors under `:global(…)`),
  `no-px-units` (use `rem` for scalable sizes).
- `createMoteCssStylelintConfig` — a factory that extends `stylelint-config-standard` and
  `stylelint-config-recess-order`, registers the `mote-css` plugin, sets `selector-class-pattern` from
  BEM, and configures `stylelint-plugin-logical-css`. Options: `blockPrefix`, `ignoreFiles`,
  `messagesLocale` (`'en'` / `'ru'`).
- Bilingual report messages: English is the default, `messagesLocale: 'ru'` switches to Russian.
