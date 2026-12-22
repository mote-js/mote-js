# Changelog

All notable changes to `@mote-js/conventions` are documented here. The format follows Keep a Changelog,
and the versions follow Semantic Versioning.

## [0.3.0] - 2026-12-22

### Changed

- The ESLint layer now registers `eslint-plugin-code-sort` and wires its `code-sort/module-order`
  and `code-sort/declaration-spacing` rules; the `mote-sort/*` ids are gone.
- `createRecommendedEslintStack` takes `values` (canon, ranking allowances, throw-guard switch)
  and `messagesLocale` directly — they used to be forwarded through `stackOptions` into
  `@mote-js/eslint-plugin`, which is now hygiene-only.
- New dependencies: `eslint-plugin-code-sort` and `@mote-js/sort-core` (the engine canon id and
  the `MessagesLocale` type the values preset references).
- `eslint-plugin-code-sort` pinned at 0.4.1: mote-js template attribute ordering and the
  `mote-js-component` script rung ship from the sorter's `./mote-js` preset, which a host spreads on
  top of the recommended stack. 0.4.1 fixes `consistent-type-imports` crash on template files.
- `renew` keeps a `peerDependencies` range intact: the devDependency version is mirrored over a peer
  entry that already holds an exact pin, so a host declaring `>=8.0.0 <9` no longer gets an exact
  version written into the contract it publishes. The pass lives in `src/cli/helpers/peer-sync.ts`.
- `renew` points the `minimumReleaseAgeExclude` pins of `pnpm-workspace.yaml` at the versions the
  manifest declares, and raises the pnpm major `.github/workflows` pins through `pnpm/action-setup`
  to the locally installed one — upward only, so a workflow ahead of the local major is reported,
  not rewritten.
- `renew` gates the workflow-pin step behind `--actions`: the flag now names what the step does —
  raising `uses:` pins through the GitHub API — and `--self`, which gated the same step, is inert.
- The shipped markdownlint ignores cover `dist/**`, so hosts with generated Pages catalogs no longer
  need a host-file override for the one exclusion.

### Added

- `./nanostaged` export: `NANO_STAGED_PRESET`, the shared nano-staged preset hosts import and
  extend — the same composition as `./eslint` and `./stylelint`. `setup-hooks` scaffolds the
  import form instead of an inline copy; the preset keeps `stylelint` off the script globs, where
  it can only fail with `CssSyntaxError`.
- `renew` reports a dependency version that falls outside the peer range the same manifest declares.
- `MoteLintValues` type export from `@mote-js/conventions/eslint`.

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
