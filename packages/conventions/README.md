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
| `./eslint` | `createRecommendedEslintStack()` — the whole ESLint layer: core, `typescript-eslint`, `jsdoc`, `perfectionist`, `unicorn`, `unused-imports`, plus the `mote/*` and `code-sort/*` rules |
| `./stylelint` | `createToolingStylelintConfig()` — the `mote-css/*` rules over the standard and property-order presets |
| `./postcss` | the PostCSS plugin set the stylesheets assume |
| `./biome` | the shared `biome.json` base (formatter and assist only) |
| `./markdownlint` | the Markdown config used for docs |
| `./nanostaged` | `NANO_STAGED_PRESET` — the shared nano-staged preset hosts import and extend |
| `./agents/RULES.md` | the same contract written for an AI agent to read |

## Usage

```js
// eslint.config.js
import { createRecommendedEslintStack } from '@mote-js/conventions/eslint';

export default [
  ...createRecommendedEslintStack({
    capabilities: { hygiene: 'recommended' },
    rules: { 'code-sort/module-order': 'error' },
    values: { moduleRanks: 'upper-camel-export' },
  }),
];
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

## CLI

The package installs a `conventions` binary:

| Command | Runs |
| --- | --- |
| `conventions lint [--fix]` | ESLint, Stylelint, Markdownlint, Biome and the typecheck over the repository |
| `conventions md-lint` | Markdownlint alone |
| `conventions publish [--dry-run]` | previews the publish gate: what the next push ships, local dependency specs refused |
| `conventions renew [--actions]` | dependency versions and tool pins; `--actions` adds `uses:` pins in `.github/workflows` |
| `conventions setup-agents` | merges `agents/RULES.md` into the host repo's `AGENTS.md` |
| `conventions setup-hooks` | scaffolds the husky pre-commit hook and the `nano-staged` config |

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
