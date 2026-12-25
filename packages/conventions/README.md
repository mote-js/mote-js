# @mote-js/conventions

The conventions of Mote JS as a composition. This package defines **no lint rules of its own** — it
picks the plugins, the values and the severities that the rule packages ship, and it ships the CLI
that runs them.

A rule lives in the package that implements it, under that package's namespace:

| Namespace | Rules | Shipped by |
| --- | --- | --- |
| `mote/*` | hygiene: `boolean-flag-naming`, `forbidden-filename-patterns`, `no-class-suffix-identifier`, `void-requires-catch`; template: `template-attribute-case`, `template-boolean-shorthand` | `@mote-js/eslint-plugin` |
| `code-sort/*` | engine: `module-order`, `declaration-spacing`; framework orderings (Svelte, Vue, mote-js) and svelte hygiene | `eslint-plugin-code-sort` |
| `mote-css/*` | BEM and stylesheet rules | `@mote-js/stylelint-plugin` |

The stack registers the sorter plugin itself, so a config written against it does not install or
import `eslint-plugin-code-sort` separately. The mote-js layer is the exception: a host spreads
`createMoteJsEslintStack()` from the sorter's `./mote-js` subpath on top of this stack — it brings the
mote-js template parser, the template attribute order and the reactive rung of component scripts —
and declares `eslint-plugin-code-sort` as a direct dependency when it does. A foreign layer of that
kind may also name a type-aware rule with no `files`, so the host closes the array with
`createUntypedTailLayer()` (see below).

Template linting lives in the stack itself: the `hasTemplateAttributeRules` capability (on by
default) layers the mote-js template parser from `@mote-js/eslint-plugin` over `**/*.html` and runs
`mote/template-attribute-case` and `mote/template-boolean-shorthand` at `error`: a camelCase
attribute name is fixed to kebab-case (mirroring the template compiler), and a boolean attribute
written `="true"` or `=""` is reported with a fix to the bare form. A host opts out with an explicit
`capabilities: { hasTemplateAttributeRules: false }`.

## Entry points

| Subpath | Gives |
| --- | --- |
| `./eslint` | `createRecommendedEslintStack()` — the whole ESLint layer: the ignores read from the host `.gitignore`, core, `typescript-eslint`, `jsdoc`, `perfectionist`, `unicorn`, `unused-imports`, plus the `mote/*` and `code-sort/*` rules — and `createUntypedTailLayer()`, the type-aware off-switch for the files the stack reads without a project |
| `./stylelint` | `createToolingStylelintConfig()` — the `mote-css/*` rules over the standard and property-order presets |
| `./postcss` | the PostCSS plugin set the stylesheets assume |
| `./biome` | the shared `biome.json` base (formatter and assist only) |
| `./markdownlint` | the Markdown baseline (`markdownlint.jsonc`) — rules plus `gitignore: true` |
| `./nanostaged` | `NANO_STAGED_PRESET` — the shared nano-staged preset hosts import and extend |
| `./nvmrc` | the Node major the stack is tested on, which `conventions setup-nvmrc` writes into a host's `.nvmrc` |
| `./rolldown` | `buildPackage()` and `runTsc()` — the bundling pipeline a host's `bin/build.js` calls: `tsc -b` declarations, then one rolldown ESM bundle |
| `./tsconfig.base.json` | the `compilerOptions` every Node/ESM package repeats — `strict`, `NodeNext`, `noEmit`, `target: ES2024` |
| `./vitest` | `createRecommendedVitestConfig()` — root, `node` environment, the `**/tests/**/*.test.ts` glob and the source aliases a package config needs |
| `./vscode/extensions` | the extension recommendations `conventions setup-vscode` merges into the host's `.vscode/extensions.json` |
| `./vscode/settings` | the editor layer `conventions setup-vscode` writes into the host's `.vscode/settings.json` |
| `./agents/RULES.md` | the same contract written for an AI agent to read |

## Usage

```js
// eslint.config.js
import { createRecommendedEslintStack } from '@mote-js/conventions/eslint';

export default [
  ...createRecommendedEslintStack({
    capabilities: { hygiene: 'recommended' },
    values: { moduleRanks: 'upper-camel-export' },
  }),
];
```

`code-sort/module-order` and `code-sort/declaration-spacing` come on at `error`: enforcing the canon is
the stack's job, so a host names them only to raise a different severity or to switch one off.

```js
// vitest.config.js
import { createRecommendedVitestConfig } from '@mote-js/conventions/vitest';

export default createRecommendedVitestConfig({ from: import.meta.url });
```

```jsonc
// tsconfig.json
{
  "compilerOptions": { "types": ["node"] },
  "extends": "@mote-js/conventions/tsconfig.base.json",
  "include": ["src/**/*.ts"]
}
```

```js
// stylelint.config.js
import { createToolingStylelintConfig } from '@mote-js/conventions/stylelint';

export default [createToolingStylelintConfig()];
```

```jsonc
// biome.json
{ "extends": ["@mote-js/conventions/biome"] }
```

```jsonc
// .vscode/settings.json — the host writes the part the shared layer never names
{
  "stylelint.validate": ["css", "svelte"],
  "yaml.schemas": { "./.vscode/github-workflow.schema.json": ".github/workflows/*.{yml,yaml}" }
}
```

`conventions setup-vscode` converges the editor files instead of replacing them: the shared values and nested
blocks are written over the host's file, string lists such as `eslint.validate` and `recommendations` are
unioned so a host adds to them without restating them, and every key the shared layer does not name survives.
The result keeps the indentation the repository already uses, and the files then pass through that repository's
own Biome: the serializer puts every list item on a line of its own while the formatter folds a short list back
into the line of its key, so the command ends with the tool that decides the layout — a rewrite running from
`prepare` lands on a clean checkout, where no `--fix` pass follows it. A directory may be named
(`conventions setup-vscode [dir]`) to converge a repository other than the current one.

`.nvmrc` is the Node source CI itself reads (`setup-node` takes it from the file before anything is installed),
so it stays a tracked file and `conventions setup-nvmrc` writes it from `./nvmrc` rather than linking it. The
command also compares the pin with the host's `engines.node`: the major the stack tests belongs to the package,
the range a published package supports stays the host's own decision, and a bump that reaches only one of the
two files is reported instead of silently overwritten.

The bundling pipeline is shared the same way: a host names its entries in `bin/build.js`, the passes come from
`./rolldown`, and the bundle lands in `dist/` — the folder every package of the family emits into.

```js
// bin/build.js
import path from 'node:path';

import { buildPackage } from '@mote-js/conventions/rolldown';

await buildPackage({
  copyTypes: VENDOR_TYPES,
  entry: path.join(packageRoot, 'src', 'index.ts'),
  external: ['node-html-parser', 'posthtml-render'],
  outFile: path.join(packageRoot, 'dist', 'index.js'),
  packageRoot,
  tscProject: 'tsconfig.build.json',
});
```

`rolldown` and `typescript` are optional peers, so a host that only imports a lint config pulls neither, while
one that bundles declares both. `copyTypes` mirrors the ambient `.d.ts` files `tsc` refuses to copy, and wiping
an output directory drops the matching `.tsbuildinfo` too — otherwise `tsc -b` considers the project current
and emits nothing into a directory that is no longer there.

`conventions build-pages` writes the GitHub Pages source — `site/_config.yml`, `site/index.md` from the README
and a copy of `CHANGELOG.md` — with the Jekyll front matter read from the `site` block of the host manifest,
falling back to `name` and `description` for a host that declares no block. `site/` is the default and `--out`
renames it; the bundle owns `dist/`, so the generated site source cannot share that directory.

```js
// nano-staged.js
import { NANO_STAGED_PRESET } from '@mote-js/conventions/nanostaged';

/** @type {import('nano-staged').Configuration} */
export default {
  ...NANO_STAGED_PRESET,
};
```

The preset carries an entry per file kind `conventions lint` reads: scripts go to ESLint and Biome, CSS to
Stylelint and Biome, markup, JSON/JSONC and YAML to Biome alone, Markdown to Markdownlint. Two entries name a
guard rather than a bare binary. Biome takes `--no-errors-on-unmatched`: it skips lockfiles by name and exits
with an error when an explicitly passed list leaves nothing processed, so a commit holding only
`package-lock.json` would otherwise fail the hook over a file the stack never reads. Markdown goes through
`conventions md-lint`, not `markdownlint-cli2` — the shipped baseline (`--config`, plus the `ignores` that spare
`agents/RULES.md`) lives in the subcommand, and a bare call would lint with upstream defaults, MD013 included,
and reject this repository's own README. The subcommand reads the paths the hook appends as its whole file list,
so `--fix` touches the staged documents and nothing the commit does not carry.

`values` only forwards what a rule declares as its own option; nothing reaches a rule through
`settings`.

A repository that develops one of the stack's plugins hands its built copy through `plugins`:
`createRecommendedEslintStack({ plugins: { 'code-sort': plugin } })`. ESLint 10 merges `plugins` by reference
identity and refuses a second object under one name, so a self-check cannot add its own plugin as another
config block — the error lands on the whole configuration rather than on one file. The option replaces the
instance the stack registers, and a name the stack does not register throws instead of being ignored: a typo
would leave the gate linting the published copy and still answer green.

The stack owns the ignore layer: it reads `<cwd>/.gitignore`, so a host does not list `dist/`, `site/`,
`node_modules/` or `tmp/` of its own — what Git does not track, ESLint does not lint. Pass
`gitignore: '<path>'` for another ignore file, or `gitignore: false` to keep the file out of the config.
A missing file adds no block, which is what lets a package nested in a workspace resolve from the
repository root. Linted sources stay linted: `bin/`, `eslint.config.js` and `nano-staged.js` are ordinary
files of the repository, and the stack only drops *type-aware* rules for the plain-JS ones.

Those files run under Node with no `tsc` project, so `projectService` is never switched on for them, and a
type-aware rule reaching one aborts the whole run — `Error while loading rule … requires type information`
kills the gate rather than one file. The same holds for the virtual path behind a Markdown code fence
(`README.md/0_0.js`), which no project resolves either. The stack therefore ends with
`createUntypedTailLayer()`, and a host that spreads a foreign layer after it repeats that call last: flat
config lets the final matching block win, which is exactly why the ordering matters. The list of globs
belongs to the stack, so the layer a host writes and the layer the stack skips cannot name different files;
`createUntypedTailLayer(['scripts/**/*.mjs'])` adds a path the repository owns and the convention does not
name.

Markdownlint takes the same source of truth on its own: `markdownlint-cli2` has a native `gitignore`
option and the shipped baseline turns it on, so a host needs no `.markdownlint-cli2.jsonc` at all unless
it changes a rule. The baseline's own `ignores` list holds only tracked fragments — `agents/RULES.md` is
committed on purpose and opens on an H2 — while every generated folder is excluded by Git itself.

## CLI

The package installs a `conventions` binary:

| Command | Runs |
| --- | --- |
| `conventions build-pages [--description <text>] [--out <dir>] [--theme <name>] [--title <text>]` | GitHub Pages source into `site/`, front matter from the manifest's `site` block |
| `conventions lint [--fix]` | ESLint, Stylelint, Markdownlint, Biome, the module-path pass and the typecheck over the repository |
| `conventions md-lint [files…]` | Markdownlint alone; named paths replace the tree glob |
| `conventions path-lint [dir]` | relative module specifiers only: each one has to resolve on disk |
| `conventions publish [--dry-run]` | previews the publish gate: what the next push ships, local dependency specs refused |
| `conventions renew [--actions]` | dependency versions, tool pins, and the files derived from the installed copy once that copy moves |
| `conventions setup-agents` | merges `agents/RULES.md` into the host repo's `AGENTS.md` |
| `conventions setup-hooks [dir]` | scaffolds or converges the husky pre-commit hook and the `nano-staged` config |
| `conventions setup-nvmrc` | writes the shared Node pin into the host's `.nvmrc` and reports an `engines.node` that asks for another major |
| `conventions setup-vscode [dir]` | converges `.vscode/settings.json` and `.vscode/extensions.json` onto the shared editor layer, keeping the host's own keys, then formats the files through the host's Biome |

`renew` raises every dependency to its newest release and keeps tool pins in step with the manifest.
When the installed `@mote-js/conventions` ends the pass on a different version than it started on, the
derived files are regenerated from that copy — `AGENTS.md`, the hook, `.nvmrc`, `.vscode/` — in a separate
process, because the running CLI resolved its own package root at startup and would otherwise read the
rules of the version it began on. A repository whose copy did not move hears a skip and keeps its files:
`setup-vscode` unions lists and a needless pass would touch what no change asked it to touch. `prepare`
carries the same commands, but a package manager does not run it on every install, which is why the
refresh belongs to `renew` rather than to the install. `--actions` adds the GitHub step: it asks the API
for the latest release of each `uses:` repository, one request per line and unauthenticated, so a host opts
into the cost rather than pays it on every run. A repository without `.github/workflows` skips the step
either way.

`path-lint` answers the question a moved suite leaves open: the specifier still reads like the old tree.
It reads the parse tree rather than the text, so a path inside a comment or inside a code sample held in a
string stays a string — the classes that made a text scan need an exemption list. It walks the files Git
directories, so generated output stays out by the same rule that keeps it out of `git status`; a target
under `build/`, `dist/`, `node_modules/` or `tmp/` is never demanded, since a clean checkout has not built
it yet, and a specifier carrying a query, a glob or a fragment (`./data.json?raw`) names no file to find.
Resolution tries the written spelling, the extensionless one and each code extension, plus the directory
with an index — the shape that lets a TypeScript source import `./plugin.js` while the file is `plugin.ts`.
The stage runs inside `lint` after Biome, so it reads the tree as the commit will hold it, and it needs the
host's `typescript`; a host without it hears `Skipped (typescript is not installed)` rather than a silence.

`publish` never publishes — the publish gate lives in CI, with provenance and the token. The command
answers the same questions the workflow asks, locally: every dependency and peer of a published
workspace must name the registry (a `link:`/`file:`/`workspace:` spec refuses the gate), and each
package prints whether the next push ships it (local version strictly ahead of `npm view`) or skips
it. `--dry-run` is the honest name of what the command always does.

A runtime dependency on a package that ships later fixes the publication order: a package that
consumes freshly moved code can only publish once the producer's version is in the registry, and
the consumer's pin must rise in the same cycle. `publish --dry-run` surfaces exactly this before
the push.

Update the package itself before running `renew` (`npm install -D @mote-js/conventions@latest`): the
command executes the installed CLI, so an outdated install drives the pass with whatever behavior that
older version shipped — the derived-file refresh included, since it is the older copy that decides whether
the version moved.

`setup-hooks [dir]` converges a hook an earlier release scaffolded rather than skipping any file that
already exists: a repository holding the generated `npx nano-staged` line gets the bare `nano-staged`,
while a host-authored body — an extra task, a manager-specific wrapper — stays exactly as the repository
wrote it, which is what makes the command safe to wire into `prepare`. The guard runs the other way too: the
command acts only when the root manifest lists `husky` among its `devDependencies` or when `.husky/` already
exists, and it prints the wiring steps only where no hook existed — `prepare` fires on every install, and
scaffolding a hook into a repository that never wired husky would be a surprise rather than a service.

The bare name is the part that carries the gate. Git runs hooks from the top of the worktree and the husky stub
prepends `node_modules/.bin` to `PATH`, so the hook names a binary the root manifest installs, while a wrapper that
resolves the package through its own lookup can return success without ever starting the linters — a green
gate over an unlinted commit. Hence `nano-staged` and `husky` belong in the root `devDependencies` of a
workspace, not on one package: a nested install puts its bin in that package's folder only.

## License

MIT
