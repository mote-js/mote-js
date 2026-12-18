# @mote-js/conventions

The conventions of Mote JS as a composition. This package defines **no lint rules of its own** — it
picks the plugins, the values and the severities that the rule packages ship, and it ships the CLI
that runs them.

A rule lives in the package that implements it, under that package's namespace:

| Namespace | Rules | Shipped by |
| --- | --- | --- |
| `mote/*` | hygiene: `boolean-flag-naming`, `forbidden-filename-patterns`, `no-class-suffix-identifier`, `void-requires-catch` | `@mote-js/eslint-plugin` |
| `mote-sort/*` | engine: `module-order`, `declaration-spacing` | `@mote-js/sort-core` |
| `mote-css/*` | BEM and stylesheet rules | `@mote-js/stylelint-plugin` |

Framework orderings (Svelte, Vue) are not here at all; they live in `eslint-plugin-code-sort`.

## Entry points

| Subpath | Gives |
| --- | --- |
| `./eslint` | `createRecommendedEslintStack()` — the whole ESLint layer: core, `typescript-eslint`, `jsdoc`, `perfectionist`, `unicorn`, `unused-imports`, plus the `mote/*` and `mote-sort/*` rules |
| `./stylelint` | `createToolingStylelintConfig()` — the `mote-css/*` rules over the standard and property-order presets |
| `./postcss` | the PostCSS plugin set the stylesheets assume |
| `./biome` | the shared `biome.json` base (formatter and assist only) |
| `./markdownlint` | the Markdown config used for docs |
| `./agents/RULES.md` | the same contract written for an AI agent to read |

## Usage

```js
// eslint.config.js
import { createRecommendedEslintStack } from '@mote-js/conventions/eslint';

export default [
  ...createRecommendedEslintStack({
    capabilities: { hygiene: 'recommended' },
    rules: { 'mote-sort/module-order': 'error' },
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

`values` only forwards what a rule declares as its own option; nothing reaches a rule through
`settings`.

## CLI

The package installs a `conventions` binary:

| Command | Runs |
| --- | --- |
| `conventions lint [--fix]` | ESLint, Stylelint, Markdownlint, Biome and the typecheck over the repository |
| `conventions md-lint` | Markdownlint alone |
| `conventions renew` | refreshes dependency and tooling pins |
| `conventions setup-agents` | merges `agents/RULES.md` into the host repo's `AGENTS.md` |
| `conventions setup-hooks` | scaffolds the husky pre-commit hook and the `nano-staged` config |

## License

MIT
