# Changelog

All notable changes to `@mote-js/conventions` are documented here. The format follows Keep a Changelog,
and the versions follow Semantic Versioning.

## [0.2.0] - 2026-12-18

### Added

- First published release.
- ESLint config preset (`@mote-js/conventions/eslint`): `createRecommendedEslintStack` composes the
  `mote` / `mote-sort` rules from `@mote-js/eslint-plugin` with `@eslint/js`, `typescript-eslint`,
  `eslint-plugin-unicorn`, `eslint-plugin-perfectionist`, `eslint-plugin-jsdoc`, and
  `eslint-plugin-unused-imports` into a ready-to-use flat config.
- Biome config base (`@mote-js/conventions/biome`): a shared JSON with formatter and assist rules
  (indent from `.editorconfig`, single quotes, 120 width, `useSortedKeys`).
- Stylelint config preset (`@mote-js/conventions/stylelint`): delegates to
  `createMoteCssStylelintConfig` from `@mote-js/stylelint-plugin`.
- PostCSS plugin pipeline (`@mote-js/conventions/postcss`): `postcss-nesting` →
  `postcss-custom-media` → `postcss-url` → `autoprefixer`.
- Markdownlint config (`@mote-js/conventions/markdownlint`): baseline options for
  `markdownlint-cli2`.
- Agents rules (`@mote-js/conventions/agents/RULES.md`): the architecture and convention contract
  for AI coding agents working on a mote-js project.
- `conventions` CLI with five subcommands:
  - `lint` — runs ESLint, Stylelint, Markdownlint, and Biome over the project.
  - `md-lint` — Markdown linting only.
  - `renew` — refreshes the lint stack configuration files.
  - `setup-agents` — merges `RULES.md` into the project's `AGENTS.md`.
  - `setup-hooks` — scaffolds Husky + `nano-staged` pre-commit hooks.
