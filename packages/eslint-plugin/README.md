# @mote-js/eslint-plugin

ESLint hygiene rules of the Mote JS conventions plus a flat-config factory that turns them on.

## Namespaces

| Namespace | Rules | Shipped by |
| --- | --- | --- |
| `mote/*` | the hygiene rules implemented in this package | `@mote-js/eslint-plugin` |
| `code-sort/*` | `module-order`, `declaration-spacing` and more | `eslint-plugin-code-sort` |

The ordering rules are not hosted here: they live in the external sorter `eslint-plugin-code-sort`,
which consumes the `@mote-js/sort-core` engine. This package does not re-host them under `mote/*`:
the namespace in a rule id says which package owns the behaviour behind it.

## Rules

- `mote/boolean-flag-naming` — a boolean predicate (a constant, or a callable returning boolean) reads as a
  question (`is*`, `has*`, `can*`, `should*`, …), a flag may also mirror the native attribute it binds
  (`checked`, `disabled`, `inert` — the whole HTML boolean-attribute list, which is why an `m-bind` key needs
  no exemption); never `show*` / `hide*`. A declared type member belongs to the contract its callers
  read and keeps the dictionary that names it — there only `show*` / `hide*` are banned — and a destructured
  shorthand borrows that member's spelling, so it is checked the same way; an alias (`{ inline: isInline }`)
  introduces an author name and takes the flag rule.
- `mote/forbidden-filename-patterns` — filename globs to forbid, with an allow list on top; with
  `requiresModulePair` a `dir/tests/<name>.test.ts` also has to carry the name of a module that really sits
  in `dir` (or of the directory itself), so a rename does not leave an orphaned suite behind.
- `mote/no-class-suffix-identifier` — an identifier must not end in a type suffix it does not carry.
- `mote/no-default-export` — a module lists its exports in an `export { }` block; `ignore` keeps the object a
  mote-js component module (`export default { props, … }`) legal without muting the rest of the file.
- `mote/void-requires-catch` — a `void`-ed promise handles its rejections.

## Usage

```js
import { createMoteEslintStack } from '@mote-js/eslint-plugin';

export default [
  ...createMoteEslintStack({
    capabilities: { hygiene: 'recommended' },
    rules: {
      'mote/void-requires-catch': 'error',
    },
  }),
];
```

| Option | Effect |
| --- | --- |
| `capabilities` | which layers the stack owns, for example `hygiene: 'recommended'`. |
| `ignoreGlobs` | extra globs the stack excludes on top of its defaults. |
| `rules` | rule ids with severity; an id left out stays off. |

In practice the entry point is `createRecommendedEslintStack` from `@mote-js/conventions`, which
composes this factory with the sorter and the third-party layers of the stack.

## Related packages

`eslint-plugin-code-sort` ships the ordering rules under `code-sort/*` on top of the
`@mote-js/sort-core` engine, `@mote-js/stylelint-plugin` the CSS rules under `mote-css/*`, and
`@mote-js/conventions` composes all of them into a stack.
