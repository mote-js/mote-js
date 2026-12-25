# Changelog

All notable changes to `@mote-js/eslint-plugin` are documented here. The format follows Keep a Changelog,
and the versions follow Semantic Versioning.

## [0.6.0] - 2026-12-25

### Changed

- `mote/boolean-flag-naming` accepts one vocabulary for a predicate name: a question verb — `is*`, `has*`,
  `can*`, `could*`, `did*`, `do*`, `does*`, `had*`, `have*`, `may*`, `must*`, `should*`, `was*`, `were*`,
  `will*`, `would*` — and, for a flag, the native attribute it mirrors. The lists that widened it are gone:
  stative third-person verbs (`needsBinding`, `ownsData`, `fits`), bare state adjectives (`visible`,
  `done`), prepositions (`inScope`) and participles (`disposed`). Nothing documented them — `agents/RULES.md`
  named a narrower rule and the README narrower still — no test covered them, and the report text promised a
  third set again, so a name could pass the linter while the convention called it wrong. A predicate asks a
  question, and a question verb says it; the forms that fell out assert ownership or name a bare state
  instead. Existing code surfaces findings and renames: `ownsData` → `hasData`, `disposed` → `isDisposed`.
- `mote/boolean-flag-naming` checks a key in a destructuring pattern as the declared member it names, not as an
  author's variable. The spelling comes from the field, whose prefix the platform dictionary owns, so only
  `show*` / `hide*` are banned there. A shorthand (`{ codeSplitting }`) was reported twice — once as a key, once
  as its value, the same identifier — and both times asked to rename a field its owner declares elsewhere; an
  alias (`{ codeSplitting: isSplit }`) introduces a new name and still takes the flag rule.
- `BOOLEAN_DOM_MIRROR_NAMES` carries the HTML boolean-attribute list whole — `allowfullscreen`, `default`,
  `formnovalidate`, `inert`, `ismap`, `itemscope` and `playsinline` join the nineteen names already there. An
  attribute name is a legal flag name wherever it stands, so a key of an `m-bind` map or of a `setAttribute`
  dictionary passes by being what it is: the rule never recognises the directive and does not need to.
- `BOOLEAN_SORT_ATTRIBUTE_PATTERN` keeps its shape (`is*` / `has*` / native attributes) — it answers another
  question, which attribute names are boolean in a mote template. Its native side grew with the list above, and
  `mote/boolean-shorthand` shares that constant, so a static `inert="true"` is reported while a `{…}` binding
  stays untouched. Attribute order travels further and arrives later: `code-sort/mote-js-template-order` imports
  the constant from the plugin copy its own install resolves, and `eslint-plugin-code-sort` 0.5.1 pins
  `@mote-js/eslint-plugin` 0.5.0. Until that package moves its pin and `@mote-js/conventions` moves the pin it
  holds on that release, a host template still sorts `inert`, `playsinline` and the rest by the nineteen names it
  had. Narrowing the pattern moves attribute order silently, which is why its shape was left alone.

## [0.5.0] - 2026-12-24

### Added

- New rule `mote/no-default-export` — `export default` is banned, and `ignore` names the paths where the form is
  legal. The ban used to be a selector inside `no-restricted-syntax`, and a selector list is a single rule entry:
  a host that needed the one legal shape it had — a mote component module is `export default { props, … }` — had
  to switch off the restrictions sharing that entry with it. Standing as a rule, it is narrowed by path and the
  sibling bans keep their severity. `createMoteEslintStack()` registers but does not enable it: the paths that
  make a default export legal belong to a framework layer or a host, so the rule arrives with an `ignore`.
- `mote/forbidden-filename-patterns` takes `requiresModulePair`. Beside the glob lists, a
  `dir/tests/<name>.test.ts` has to carry the name of a module that really sits in `dir` — `dir/<name>.ts`,
  `dir/<name>/index.ts`, `dir/index.ts`, or, when the suite is named after its own folder, at least one
  production module inside it rather than a barrel invented to satisfy the rule. A dotted tail narrows the suite
  to one aspect instead of naming a second module (`styles.plugin.test.ts` is still `styles.ts`), and a `tests`
  folder at the launch directory stays exempt, because a cross-cutting suite there has no one module to pair
  with. Findings carry the new `orphanTestFile` message id, so renaming a module drags its suite after it
  instead of leaving an orphan behind.
- `createMoteEslintStack({ capabilities: { hygiene: 'recommended' } })` states the suite layout as a convention
  rather than a suggestion: `allow: ['**/tests/*.test.ts']` grants exactly one `tests` folder lying next to the
  module it tests, `forbid: ['**/*.spec.ts', '**/*.test.ts']` rejects every other placement, and
  `requiresModulePair: true` makes the granted name mean something. A host that wants the canon spreads the
  stack; it no longer widens the rule in its own `eslint.config.js`.

### Changed

- The bundle ships from `dist/`: `exports` and `files` move off `build/`, the folder every package of the
  family emits into, so a repository `.gitignore` keeps a single line for generated code. Import specifiers
  stay unchanged — a consumer resolves the package through `exports` and never names the folder behind it.
- `mote/forbidden-filename-patterns` skips a `dist` path segment beside `build` and `node_modules`: the rule
  guards the sources a repository authors, and a generated bundle folder is not one whichever name the
  layout gives it.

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
