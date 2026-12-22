# @mote-js/conventions

The conventions of Mote JS as a composition. This package defines **no lint rules of its own** — it
picks the plugins, the values and the severities that the rule packages ship, and it ships the CLI
that runs them.

A rule lives in the package that implements it, under that package's namespace:

| Namespace | Rules | Shipped by |
| --- | --- | --- |
| `mote/*` | hygiene: `boolean-flag-naming`, `forbidden-filename-patterns`, `no-class-suffix-identifier`, `void-requires-catch` | `@mote-js/eslint-plugin` |
| `code-sort/*` | engine: `module-order`, `declaration-spacing`; framework orderings (Svelte, Vue, mote-js) and svelte hygiene | `eslint-plugin-code-sort` |
| `mote-css/*` | BEM and stylesheet rules | `@mote-js/stylelint-plugin` |

The stack registers the sorter plugin itself, so a config written against it does not install or
import `eslint-plugin-code-sort` separately. The mote-js layer is the exception: a host spreads
`createMoteJsEslintStack()` from the sorter's `./mote-js` subpath on top of this stack — it brings the
mote-js template parser, the template attribute order and the reactive rung of component scripts —
and declares `eslint-plugin-code-sort` as a direct dependency when it does.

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
| `conventions renew [--actions]` | dependency versions and tool pins; `--actions` adds `uses:` pins in `.github/workflows` |
| `conventions setup-agents` | merges `agents/RULES.md` into the host repo's `AGENTS.md` |
| `conventions setup-hooks` | scaffolds the husky pre-commit hook and the `nano-staged` config |

`renew` raises every dependency to its newest release and keeps tool pins in step with the manifest.
`--actions` adds the GitHub step: it asks the API for the latest release of each `uses:` repository,
one request per line and unauthenticated, so a host opts into the cost rather than pays it on every
run. A repository without `.github/workflows` skips the step either way.

## License

MIT
