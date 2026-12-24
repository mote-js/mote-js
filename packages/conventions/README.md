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
and declares `eslint-plugin-code-sort` as a direct dependency when it does.

Template linting lives in the stack itself: the `hasTemplateAttributeRules` capability (on by
default) layers the mote-js template parser from `@mote-js/eslint-plugin` over `**/*.html` and runs
`mote/template-attribute-case` and `mote/template-boolean-shorthand` at `error`: a camelCase
attribute name is fixed to kebab-case (mirroring the template compiler), and a boolean attribute
written `="true"` or `=""` is reported with a fix to the bare form. A host opts out with an explicit
`capabilities: { hasTemplateAttributeRules: false }`.

## Entry points

| Subpath | Gives |
| --- | --- |
| `./eslint` | `createRecommendedEslintStack()` — the whole ESLint layer: the ignores read from the host `.gitignore`, core, `typescript-eslint`, `jsdoc`, `perfectionist`, `unicorn`, `unused-imports`, plus the `mote/*` and `code-sort/*` rules |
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
The result keeps the indentation the repository already uses, so a generated file never becomes the thing
`biome check` reports.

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

`values` only forwards what a rule declares as its own option; nothing reaches a rule through
`settings`.

The stack owns the ignore layer: it reads `<cwd>/.gitignore`, so a host does not list `dist/`, `site/`,
`node_modules/` or `tmp/` of its own — what Git does not track, ESLint does not lint. Pass
`gitignore: '<path>'` for another ignore file, or `gitignore: false` to keep the file out of the config.
A missing file adds no block, which is what lets a package nested in a workspace resolve from the
repository root. Linted sources stay linted: `bin/`, `eslint.config.js` and `nano-staged.js` are ordinary
files of the repository, and the stack only drops *type-aware* rules for the plain-JS ones.

Markdownlint takes the same source of truth on its own: `markdownlint-cli2` has a native `gitignore`
option and the shipped baseline turns it on, so a host needs no `.markdownlint-cli2.jsonc` at all unless
it changes a rule. The baseline's own `ignores` list holds only tracked fragments — `agents/RULES.md` is
committed on purpose and opens on an H2 — while every generated folder is excluded by Git itself.

## CLI

The package installs a `conventions` binary:

| Command | Runs |
| --- | --- |
| `conventions build-pages [--description <text>] [--out <dir>] [--theme <name>] [--title <text>]` | GitHub Pages source into `site/`, front matter from the manifest's `site` block |
| `conventions lint [--fix]` | ESLint, Stylelint, Markdownlint, Biome and the typecheck over the repository |
| `conventions md-lint` | Markdownlint alone |
| `conventions publish [--dry-run]` | previews the publish gate: what the next push ships, local dependency specs refused |
| `conventions renew [--actions]` | dependency versions and tool pins; `--actions` adds `uses:` pins in `.github/workflows` |
| `conventions setup-agents` | merges `agents/RULES.md` into the host repo's `AGENTS.md` |
| `conventions setup-hooks` | scaffolds the husky pre-commit hook and the `nano-staged` config |
| `conventions setup-nvmrc` | writes the shared Node pin into the host's `.nvmrc` and reports an `engines.node` that asks for another major |
| `conventions setup-vscode` | converges `.vscode/settings.json` and `.vscode/extensions.json` onto the shared editor layer, keeping the host's own keys |

`renew` raises every dependency to its newest release and keeps tool pins in step with the manifest.
`--actions` adds the GitHub step: it asks the API for the latest release of each `uses:` repository,
one request per line and unauthenticated, so a host opts into the cost rather than pays it on every
run. A repository without `.github/workflows` skips the step either way.

`publish` never publishes — the publish gate lives in CI, with provenance and the token. The command
answers the same questions the workflow asks, locally: every dependency and peer of a published
workspace must name the registry (a `link:`/`file:`/`workspace:` spec refuses the gate), and each
package prints whether the next push ships it (local version strictly ahead of `npm view`) or skips
it. `--dry-run` is the honest name of what the command always does.

A runtime dependency on a package that ships later fixes the publication order: a package that
consumes freshly moved code can only publish once the producer's version is in the registry, and
the consumer's pin must rise in the same cycle. `publish --dry-run` surfaces exactly this before
the push.

Update the package itself before running `renew` (`npm install -D @mote-js/conventions@latest`):
the command executes the installed CLI, so an outdated install drives the pass with whatever
behavior that older version shipped.

## License

MIT
