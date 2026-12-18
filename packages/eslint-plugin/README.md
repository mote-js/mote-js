# @mote-js/eslint-plugin

ESLint rules of the Mote JS conventions plus a flat-config factory that turns them on with the
values the stack picked.

## Namespaces

| Namespace | Rules | Shipped by |
| --- | --- | --- |
| `mote/*` | the hygiene rules implemented in this package | `@mote-js/eslint-plugin` |
| `mote-sort/*` | `module-order`, `declaration-spacing` | `@mote-js/sort-core` |

The factory registers both plugins, so a config written against it does not import the engine
separately. This package does not re-host the ordering rules under `mote/*`: the namespace in a rule
id says which package owns the behaviour behind it.

## Rules

- `mote/boolean-flag-naming` — boolean state is named `is*` / `has*`, never `show*` / `hide*`.
- `mote/forbidden-filename-patterns` — filename globs to forbid, with an allow list on top.
- `mote/no-class-suffix-identifier` — an identifier must not end in a type suffix it does not carry.
- `mote/void-requires-catch` — a `void`-ed promise handles its rejections.

## Usage

```js
import { createMoteEslintStack } from '@mote-js/eslint-plugin';

export default [
  ...createMoteEslintStack({
    capabilities: { hygiene: 'recommended' },
    rules: {
      'mote-sort/declaration-spacing': 'error',
      'mote-sort/module-order': 'error',
    },
  }),
];
```

| Option | Effect |
| --- | --- |
| `capabilities` | which layers the stack owns, for example `hygiene: 'recommended'`. |
| `ignoreGlobs` | extra globs the stack excludes on top of its defaults. |
| `messagesLocale` | report language of the rules this stack turns on. |
| `rules` | rule ids with severity; an id left out stays off. |
| `values` | values handed to the rules as their options: `moduleRanks`, the ranking allowances, `isThrowGuardLazyConstEnabled`. |

In practice the entry point is `createRecommendedEslintStack` from `@mote-js/conventions`, which
composes this factory with the third-party layers of the stack.

## Related packages

`@mote-js/sort-core` ships the ordering engine, `@mote-js/stylelint-plugin` the CSS rules under
`mote-css/*`, and `@mote-js/conventions` composes all of them into a stack.
