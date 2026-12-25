# Changelog

All notable changes to `@mote-js/conventions` are documented here. The format follows Keep a Changelog,
and the versions follow Semantic Versioning.

## [0.5.4] - 2026-12-25

### Changed

- `eslint-plugin-code-sort` moves to 0.5.2, the release that pins `@mote-js/eslint-plugin` 0.6.0. It closes a
  split dictionary: `code-sort/mote-js-template-order` builds attribute order from the plugin's
  `BOOLEAN_SORT_ATTRIBUTE_PATTERN`, and it reads that constant from the plugin copy its own install resolves —
  the previous sorter release resolved 0.5.0, where the native side of the list stopped at nineteen names. A host
  on 0.5.3 therefore accepted `inert` as a flag name, because the naming rule runs from the stack's 0.6.0, while
  sorting `inert` among the non-boolean attributes of the same template. One copy answers both questions, so
  adopting this release moves attribute order in any mote template carrying one of the seven names the mirror
  list gained; `mote/boolean-shorthand` reported them already, since that rule lives in the plugin.
- Nothing else in the stack moves: the peer floor `@mote-js/eslint-plugin` `>=0.6.0 <1`, the exact 0.6.0
  dependency, the commands and the shipped configs are what 0.5.3 carried. This version exists to deliver the
  sorter pin — the channel through which a host reads the attribute dictionary at all.

## [0.5.3] - 2026-12-25

### Changed

- `conventions setup-hooks [dir]` reads the repository before it writes to it. The command acts when the root
  manifest lists `husky` among its `devDependencies` or when `.husky/` already exists, and reports a skip
  otherwise; the three wiring steps now print only in a repository that had no hook at all, because a hook that
  is already there means husky runs from `prepare` and repeating the instruction is noise. Both halves answer the
  same caller — `scripts.prepare` fires on every install, and a command that scaffolded unconditionally would put
  `.husky/pre-commit` into projects that never wired husky while repeating its advice on each of them. The
  workspace's own `prepare` runs the command now, so a checkout holding the outdated `npx nano-staged` line is
  converged on the next install instead of waiting for someone to notice that a green commit gate meant nothing.
- The stack pins `@mote-js/eslint-plugin` 0.6.0, whose `mote/boolean-flag-naming` now accepts only the
  question verbs the canon names (`BOOLEAN_QUESTION_VERB_WORDS`), and the peer floor moved to `>=0.6.0 <1`
  with it: an older plugin enforces a vocabulary wider than the one `agents/RULES.md` documents, which is the
  drift this release closes. A host adopting 0.5.3 sees findings on names that used to pass — a boolean
  constant or a boolean-returning function called `disposed`, `ownsData`, `inScope` — and renames them to the
  question form. The canon paragraph states the boundary that check always had: a declared type member keeps the
  dictionary spelling its owner chose, the shorthand destructuring it borrows that spelling, and an alias is an
  author name checked as a flag. The mirror side widened to the whole HTML boolean-attribute list, so
  `mote/boolean-shorthand` reports a static `inert="true"` it used to let through. A host template does not sort
  those names among the booleans yet: `code-sort/mote-js-template-order` reads the pattern from the plugin copy
  its install resolves, and `eslint-plugin-code-sort` 0.5.1 pins `@mote-js/eslint-plugin` 0.5.0 — the order
  follows once that pin moves and this package pins the release carrying it.
- The published `dependencies` moved to what the workspace actually runs. `markdownlint-cli2` 0.25.0 closes a
  drift where the repository declared 0.25.0 at its root while `conventions md-lint` drove the 0.24.2 copy
  beside it: the CLI resolves the tool from its own package, so the root pin never reached the run. A host
  therefore sees the markdown rules it was already being tested against, and any new finding belongs to the
  version its own lockfile had picked. `eslint-plugin-code-sort` 0.5.1 arrives with it, narrowing that plugin's
  thrown-`Response` allowance to typed sources.
- `conventions renew` refreshes the files derived from the installed copy — `AGENTS.md`, the pre-commit hook,
  `.nvmrc`, `.vscode/` — when the install left a different `@mote-js/conventions` version under `node_modules`
  than the pass started from, and reports a skip when the version did not move, because a needless pass would
  touch files no change asked it to touch. The refresh spawns the newly installed CLI instead of calling its
  own generators: a running process resolved its package root at startup, so the text it reads is that of the
  version it began on. This closes a case a repository can sit in today: `prepare` carries the same commands,
  but the package manager does not run it on every install, so a host could raise its pin and keep the previous
  release's contract text in a tracked `AGENTS.md` with no diff to show for it.

## [0.5.2] - 2026-12-25

### Added

- `conventions setup-hooks [dir]` converges another repository, the way `setup-vscode` and `path-lint` take a
  directory. The module exports `setupHooks({ directory })` rather than executing on import, so the behavior a
  host depends on — the scaffold, the convergence of an older generated hook, the host-authored hook left
  alone — is covered by a suite instead of by a commit that passes quietly.
- `NANO_STAGED_PRESET` covers every file kind `conventions lint` reads: markup, JSONC and YAML join the Biome
  globs, and Markdown gets an entry of its own. It runs through `conventions md-lint` rather than
  `markdownlint-cli2`, because that is where the shipped baseline lives — a bare call takes upstream defaults,
  MD013 included, and would reject the long lines this repository's own README is written with. `md-lint` now
  takes the paths the hook appends too: named files replace the `**/*.md` glob, so `--fix` reaches the staged
  documents and cannot rewrite a file the commit never carried.
- `./eslint` exports `createUntypedTailLayer(extraGlobs?)` — the block that switches the type-aware rules off for
  the files the stack reads without a `tsconfig` project (`**/*.config.*`, `**/bin/**/*.js`, `nano-staged.js`,
  `**/*.d.ts`) and for the virtual path a Markdown fence produces (`**/*.md/**`) — and the stack ends with it. A host
  that spreads a foreign layer after the stack repeats that call last: flat config lets the final matching block win,
  and ESLint aborts the *whole* run rather than one file once a rule needing type information reaches a file with no
  parser services (`Error while loading rule … requires type information`). `extraGlobs` adds a path the repository
  owns and the convention does not name. The block's glob list covers the one the typed layer excludes from
  `projectService`, and the separate `**/*.d.ts` block folds into it, so the two halves cannot drift apart.

### Changed

- `eslint-plugin-code-sort` is pinned at 0.5.0. The composer registers the plugin that every `code-sort/*` rule of
  the framework layers resolves against, so a copy behind the host's own pin means two engines and two message
  vocabularies under one namespace. 0.5.0 is also the release whose `createMoteJsEslintStack()` takes a single
  `include` in place of the `scriptFiles`/`templateFiles` pair and states the thrown `Response` and the component
  `export default` inside its own layer, which is what lets a host config stop restating both.
- The `@mote-js/eslint-plugin` peer narrows from `*` to `>=0.5.0 <1`. A wildcard peer is satisfied by any copy in
  the tree, including the one an older dependency brings with it, and the version before 0.5.0 has no
  `no-default-export` rule to register — the host then loses the whole `mote/*` layer while the configuration
  loads (`Could not find "no-default-export" in plugin "mote"`), and every other finding of the run stays hidden
  behind that one error. The floor names the release the stack's rules were written against.

### Fixed

- `conventions setup-hooks` scaffolds the pre-commit body as `nano-staged`, not `npx nano-staged`. The husky
  stub puts `node_modules/.bin` at the front of `PATH` before it runs the file, so the bare name reaches the
  installed bin, while `npx` resolves the package through its own lookup first and, when that lookup misses,
  returns code 0 with an empty output without starting the process — the hook reports a green gate and the
  commit lands unlinted. A wrapper cannot gate anything once it fabricates the exit code: that success is
  indistinguishable from the tool having run and found nothing.
- The command rewrites a `.husky/pre-commit` it generated itself, and only that one. Writing the hook on
  absence alone left every host that had ever run the command pinned to the broken line, since the file was
  present by definition. The call line is what gets recognised, so a comment the repository put above it
  survives the convergence, while a hook carrying a second task — an extra command, a manager-specific
  wrapper — stays exactly as the repository wrote it: the command never guesses what a foreign task means.
- The preset's Biome entries pass `--no-errors-on-unmatched`. Biome skips lockfiles by name and answers with an
  error once an explicitly passed list leaves nothing processed, so a commit carrying only `package-lock.json`
  failed the hook over a file the stack deliberately never reads. A real formatting diff still blocks the
  commit, and the tree-wide pass in `conventions lint` keeps its strict exit code.

## [0.5.1] - 2026-12-25

### Added

- `createRecommendedEslintStack({ plugins })` hands a host's own plugin object to the stack in place of the
  registry copy — the shape a repository needs to lint itself with the plugin it develops. ESLint 10 merges
  `plugins` by reference identity and rejects a second object under one name (`Cannot redefine plugin`), so a
  built copy cannot arrive as an extra block: the error takes the whole configuration down rather than one
  file, and the gate reports nothing at all. An override for a name the stack does not register throws, since
  a silently ignored one would leave the gate linting the published copy and still answer green.
- `conventions lint` closes with a `Paths…` stage, and `conventions path-lint [dir]` runs that stage on its own:
  every relative module specifier of a repository file has to resolve on disk. The pass reads the parse tree
  (`import`, `export … from`, `import()`, `require`, `vi.mock`), so a path inside a comment or inside a code
  sample held in a string stays a string — the classes that made a text scan need an exemption list — and it
  takes its file list from Git, so generated output is absent by the same rule that keeps it out of
  `git status`. It is a CLI stage rather than an ESLint rule on purpose: the ESLint cache invalidates an entry
  on the linted file and the config hash, never on the existence of what that file imports, so moving only the
  target leaves the unchanged importer cached green — precisely the failure a suite-and-fixture move produces.
  The parser comes from the host's `typescript`, where `tsc` already lives, and a host without it skips the pass.

### Fixed

- `conventions md-lint` answers once, and `conventions lint` no longer runs a stray Markdown pass ahead of
  ESLint. Every CLI module lands in the same `dist/cli.js`, where `import.meta.main` answers for the whole
  bundle rather than for the module that carries it, so the self-run of `md-lint.ts` fired on each command
  that reached the helper — and reached it ahead of the tool that rewrites the fences markdownlint checks.
- `conventions setup-vscode` ends by running the host's own Biome over the editor files it owns. The layers are
  serialized by `JSON.stringify`, which puts every list item on a line of its own, while Biome folds a short list
  back into the line of its key — so the file the command rewrote was the one thing `pnpm lint` refused. A host
  feels it only on a runner: `prepare` runs the command on a clean checkout, where no `--fix` pass follows it to
  fold the list back, while the locally formatted copy of the same repository answers green. The pass also covers
  a file the merge found current, since a repository can carry a list broken across lines from before it existed,
  and it is skipped with a report where Biome is not installed or its configuration does not resolve. The command
  takes a directory (`conventions setup-vscode [dir]`), the way `path-lint` does, so a caller converges another
  repository — or a scratch host under test.

## [0.5.0] - 2026-12-24

### Added

- `createRecommendedEslintStack()` reads the repository `.gitignore` into its ignore layer
  (`gitignore?: boolean | string`, on by default): a host no longer restates `build/`, `dist/`,
  `node_modules/` or `tmp/` in `eslint.config.js`, and the patterns resolve against the ignore file
  (`gitignoreResolution`), so a package nested in a workspace inherits the root's list. `gitignore: false`
  opts out, an explicit path names another file, and a missing file adds no block rather than throwing at
  config load.
- The ignore layer also skips minified assets (`**/*.min.*`) on its own. A vendored `foo.min.js` is machine
  output Git keeps tracking, so reading the ignore file cannot reach it, and parsing one reports on code nobody
  wrote; a host no longer adds its own `{ ignores: ['**/*.min.*'] }` block.
- The Markdown baseline turns on `markdownlint-cli2`'s native `gitignore` option, so the generated folders
  (`build/`, `dist/`, `tmp/`, `node_modules/`) are excluded by Git rather than by a hand-maintained list:
  `.gitignore` is the ignore source of truth for every linter the package wires. Its `ignores` now hold only
  the tracked fragments (`agents/**`, `packages/**/agents/**`), which is what makes a host's own
  `.markdownlint-cli2.jsonc` redundant unless it changes a rule.
- `createRecommendedEslintStack()` enables `code-sort/module-order` and `code-sort/declaration-spacing` at
  `error` on its own: the ordering canon is the stack's contract rather than a per-host opt-in, so a host
  names the two rules only to change a severity or switch one off, and its `eslint.config.js` can be a bare
  spread of the stack.
- New `./vitest` export — `createRecommendedVitestConfig({ aliases, from, include })` — carries the part of a
  Vitest config that every package repeats: `root` taken from the config file, the `node` environment, the
  `**/tests/**/*.test.ts` glob and the 30-second case timeout. The glob reads any `tests` folder at any depth,
  which is where the layout puts a suite — beside the module it tests, inside `src` — so a package needs no
  config of its own unless it narrows the sweep or adds non-TypeScript suites. Aliases are given relative to the
  config file and resolved to the absolute paths Vite expects.
- New `./tsconfig.base.json` export holds the `compilerOptions` the Node/ESM packages repeat word for word
  (`module`/`moduleResolution: NodeNext`, `noEmit`, `noUncheckedIndexedAccess`, `skipLibCheck`, `strict`,
  `target: ES2024`, `verbatimModuleSyntax`). A consumer extends it and layers only what differs — `types`,
  `allowJs`/`checkJs`, its own `include` globs.
- New `./nvmrc` carries the Node major the stack is tested on, and the new `conventions setup-nvmrc` writes it
  into the host's `.nvmrc` — the file `actions/setup-node` reads before any install, so it stays tracked rather
  than linked or generated on demand. The command also compares the pin with the host's `engines.node` and
  warns when the two name different majors; the supported range itself stays the host's to declare.
- New `./vscode/settings` and `./vscode/extensions` layers carry the editor settings every repository on the
  stack asks for, and the new `conventions setup-vscode` subcommand converges a host's `.vscode/settings.json`
  and `.vscode/extensions.json` onto them: shared values and nested blocks win, string lists are unioned so a
  host adds its languages and extensions without restating the shared ones, keys the layers never name stay
  as written, and the file keeps the indentation the repository uses — the host's own part (`stylelint.validate`,
  a framework formatter, a vendored schema) is what a developer edits. A file that does not parse is reported
  and left alone rather than overwritten.
- New `./rolldown` export carries the bundling pipeline each package repeated: `runTsc()` starts `tsc -b` through
  `node` rather than a package-manager shim, `buildPackage()` emits one ESM bundle with explicit `external`,
  turns sourcemaps on only beside a declarations pass, mirrors ambient `.d.ts` files through `copyTypes` and
  marks a shebang bundle executable. Wiping an output directory now also drops the matching `.tsbuildinfo`,
  without which `tsc -b` considers the project current and leaves the directory empty. `rolldown` and
  `typescript` are declared optional peers, so a host that imports only a config pulls neither. The monorepo's
  packages import this export instead of `@mote-js/tooling/bin/rolldown/build-package.mjs`, and that copy is
  gone: the forks had already drifted, the stamp invalidation living only in the private one and the ambient
  copy only in the host's.
- New `conventions build-pages` writes the GitHub Pages source a host scripted by hand: `site/_config.yml`,
  `site/index.md` (the README under a Jekyll front matter) and a copy of `CHANGELOG.md`, with `title`,
  `description` and `theme` read from the manifest's `site` block and `--title`, `--description`, `--theme` and
  `--out` overriding it. A value that would parse as a YAML mapping is quoted, so a description carrying a
  colon no longer breaks the Jekyll build.

### Changed

- The package bundles into `dist/`: `bin`, the `exports` map, `files` and `tsconfig.build.json` moved off
  `build/`, and the rest of the monorepo's packages moved with them. One output folder name across the family
  is what lets a repository `.gitignore` carry a single line for generated code. The import specifiers stay
  unchanged — `@mote-js/conventions/eslint`, `/rolldown` and the rest resolve through `exports`, so the
  directory behind them is invisible to a consumer.
- `conventions build-pages` writes into `site/` by default now that `dist/` holds the bundle; a host points the
  `source:` of its Pages job at that folder rather than at the published output.
- The shipped Biome base lists `dist` and `site` in `files.includes` — `build` stays for a consumer that still
  bundles there, the `site/build` entry goes as nothing writes it — and
  `createMoteCssStylelintConfig()` ignores generated folders at any depth (`**/build/**`, `**/dist/**`) instead
  of spelling out the monorepo layout, so a host with a nested workspace keeps working without overriding
  `ignoreFiles`.
- `@mote-js/eslint-plugin` is pinned at 0.5.0 — the release that moved its bundle to `dist/`, taught
  `mote/forbidden-filename-patterns` to skip that segment, added `mote/no-default-export` and gave the filename
  rule its module pairing. The dependency ships ahead of this one in the publish queue, and the exact pin is what
  keeps `pnpm` linking the workspace copy rather than pulling the registry one.
- `@mote-js/sort-core` and `@mote-js/stylelint-plugin` are pinned at 0.2.1 — the releases that carry the same
  move of the bundle into `dist/` and the depth-independent `ignoreFiles` of `createMoteCssStylelintConfig()`
  named above. Both ship ahead of this version in the publish queue.
- The ban on `export default` stops being a selector inside `no-restricted-syntax` and becomes the rule
  `mote/no-default-export`, enabled at `error`. A selector list is one entry, so the last matching block won it
  whole: a host that found one legal shape in it — a mote component module is `export default { props, … }` —
  had to switch off the inline-export and arrow bans that shared the entry. As a rule it is narrowed by path
  through `ignore`, and the two remaining selectors stay in force wherever the ban was needed.
- The recommended stack now carries the suite layout, because the plugin's hygiene defaults gained
  `requiresModulePair` and an `allow` of exactly `**/tests/*.test.ts`: one flat `tests` folder per product
  directory, named after a module that really sits beside it. A host no longer overrides
  `mote/forbidden-filename-patterns` to admit `tests/**` or to bless `__tests__/`; it moves its suites, and
  `typecheck`, `tsconfig.build.json` and the published `files` follow the move (`include: ["src/**/*.ts"]`,
  `exclude: ["src/**/tests/**"]`, `"!src/**/tests/**"` where sources ship for sourcemaps).

### Fixed

- A package's own README stops failing its lint pass. The fence block of the recommended stack exempts
  `**/*.md/*.js` and `**/*.md/*.ts` from the module-export canon and named only the `no-restricted-syntax`
  selectors; once the default-export ban travelled as its own rule id, a sample showing the flat-config shape —
  which is `export default` — survived the block that says a fence is exempt from it.

### Documentation

- `agents/RULES.md` records the shape these changes imply: a host lint config is thin by contract and carries
  no hand-rolled ignore list nor a routine rule declaration, a suite lives in one flat `tests` folder beside the
  module whose name it carries — the four legal pairings, the aspect tail and the root-level exemption included —
  and a package that ships `src` excludes `**/tests/**` from it, so a test never reaches a consumer's install.
  A tool folder that ships its own `.gitignore` (`.codegraph/`, `.serena/`, `.husky/_/`) is left out of the
  repository root file, which ignores the folder from the inside instead, and a root pattern stands only where the
  repository has a producer for that path. The `./tsconfig.base.json` and `./vitest` exports are named there as
  the shared source the host configs extend or call rather than copy, `setup-vscode` and `setup-nvmrc` as the
  commands `prepare` runs so an editor config and the Node pin stay projections of the shipped layer instead of a
  second copy of it; `./rolldown` and `build-pages` are named as the build mechanics a host calls with its own
  entries rather than forks.
- The same contract names the guard a host puts in its workflows: `.nvmrc` is committed because `setup-node`
  reads it before any install could generate it, so a step after the install reruns `setup-nvmrc` and fails on
  `git diff --exit-code -- .nvmrc`. A pin raised here then surfaces as a red run in the consumer instead of as a
  runner quietly building on a Node that consumer no longer supports.
- And the same contract says where the type-check belongs: inside `conventions lint`, after the linters and after
  the formatter, and only when lint came back clean — a type error reported against a tree the linters still want
  to rewrite describes code that is about to move. `lint:fix` carries that same gate, CI gates on `pnpm lint` alone,
  and the monorepo dropped the separate `Typecheck` step its workflow had grown: one order, one gate, one red
  heading across the family, which is the arrangement `site-platform` had already settled on.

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
