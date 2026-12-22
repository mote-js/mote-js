# Changelog

All notable changes to `@mote-js/conventions` are documented here. The format follows Keep a Changelog,
and the versions follow Semantic Versioning.

## [0.4.1] - 2026-12-23

### Fixed

- `renew` keeps the quote style of a `minimumReleaseAgeExclude` list: pnpm appends its own lines
  unquoted, and YAML reads an unquoted scalar starting with `@` as an error, so a rewritten scoped
  entry is wrapped in the quote style the list already uses.
- `renew` skips workspace packages when raising dependencies: `--latest` overwrote the exact internal
  pins with the registry newest, and a pin no longer matching the workspace version broke the local
  link (`linkWorkspacePackages` links only an exact match).
- Packages declare the type providers their sources import: `@types/estree` for `@mote-js/sort-core`,
  `postcss` and `stylelint` for `@mote-js/stylelint-plugin` — a strict layout resolves nothing a
  manifest does not declare.

### Changed

- `eslint-plugin-code-sort` pinned at 0.4.4: its mote-js template parser and the boolean
  attribute dictionary now ship from `@mote-js/eslint-plugin` — one implementation instead of
  two, so the boolean name dictionary cannot drift between packages. 0.4.4 also declares the
  peer `minimatch >=11.0.0 <12`, the same range the plugin carries; `eslint >=10.14.0` brings
  `minimatch ^11.0.5`, so resolution holds. Attribute groups are unchanged relative to 0.4.3.

### Documentation

- README on publication order: a runtime dependency on a package that ships later fixes the queue —
  the consumer can only publish once the producer's registry version exists, and its pin must rise
  in the same cycle; `publish --dry-run` surfaces exactly that before the push.

## [0.4.0] - 2026-12-22

### Changed

- `eslint-plugin-code-sort` pinned at 0.4.3, skipping the deprecated 0.4.2: its `peerDependencies`
  were written as exact versions (`typescript: 6.0.3` among them), which fails installation with
  `ERESOLVE` on any host below TypeScript 6; 0.4.3 carries ranges again. 0.4.3 also normalizes
  kebab-case boolean names (`is-primary`, `has-submit-button`) to camelCase before the pattern
  check, so they land in the boolean group after valued attributes in template ordering.
- `@mote-js/eslint-plugin` pinned at 0.4.0: the plugin owns the mote-js template layer now —
  the template parser (`moteJsTemplateParser`), the template AST types, and the boolean
  attribute dictionary (`BOOLEAN_SORT_ATTRIBUTE_PATTERN`) ship from it.
- Peer ranges widened where a host on `pnpm update --latest` would leave the contract:
  `@eslint/markdown` accepts `^8 || ^9`, `eslint-plugin-unicorn` accepts `^79 || ^80 || ^81`
  — the majors the tool keeps up with, so `checkPeerRanges` stops warning permanently.

### Added

- Template linting: the stack enables the `hasTemplateAttributeRules` capability by default,
  which layers the mote-js template parser over `**/*.html` and turns
  `mote/template-attribute-case` and `mote/template-boolean-shorthand` on at `error`: a
  camelCase attribute name is fixed to kebab-case (mirroring the template compiler's
  `E_CAMEL_CASE_ATTRIBUTE`), and a boolean attribute written `="true"` or `=""` is reported
  with a fix to the bare form, any other static value is reported without one (HTML presence
  means true; binding or removal is a human decision). A host opts out through an explicit
  `capabilities: { hasTemplateAttributeRules: false }`.
- `conventions publish [--dry-run]`: the publish gate as a command — it walks the workspaces,
  refuses local (`link:`/`file:`/`workspace:`) dependency and peer specs, and prints what the
  next push ships (local version strictly ahead of `npm view`) versus skips. It never
  publishes; the gate itself stays in CI, with provenance and the token.

### Documentation

- The README notes that `renew` executes the installed CLI: update `@mote-js/conventions` itself
  before running it, so a host never drives the pass with an outdated binary.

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
