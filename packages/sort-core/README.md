# @mote-js/sort-core

The ordering engine behind the Mote JS conventions. It reads a script or module body and reports the
declarations that stand out of order: which part they belong to, how they sort inside that part, and
whether a dependent sits below what it depends on.

The engine is framework-free. Every recognizer that needs framework knowledge — reactive macros,
composable buckets, lifecycle hooks, `defineExpose` — arrives from the consumer as an injected
descriptor, so `@mote-js/*` can ship a neutral canon while a Vue or Svelte canon lives outside it.

## What it checks

| Check | Message id |
| --- | --- |
| A declaration sits in a part that comes after a higher-ranked part | `partOrder` |
| Names inside one part are not alphabetical | `alphabet` |
| Sub-buckets inside a part are out of order (`ref → reactive → computed`, macro order) | `subOrder` |
| A dependent stands above the entity it uses | `dependency` |
| A multiline declaration needs a blank line before it | `blankLine` |
| The first declaration after the import block needs a blank line | `blankLineAfterImport` |
| A JSDoc comment must stay flush with its declaration | `commentTight` |

## Install

```sh
npm install -D @mote-js/sort-core
```

`eslint`, `@typescript-eslint/utils` and `typescript` are peer dependencies.

## Using the ready-made rules

`moteSortPlugin` carries the single built-in canon: UPPER_SNAKE constants, factory callables,
camelCase data, `let`, functions, executable code, exports. Under this package the rules live in
the `mote-sort` namespace:

```js
// eslint.config.js
import { moteSortPlugin } from '@mote-js/sort-core';

export default [
  {
    files: ['**/*.ts'],
    plugins: { 'mote-sort': moteSortPlugin },
    rules: {
      'mote-sort/declaration-spacing': 'error',
      'mote-sort/module-order': 'error',
    },
  },
];
```

For the conventions stack this face is superseded: `eslint-plugin-code-sort` publishes the same
rules as `code-sort/module-order` and `code-sort/declaration-spacing`, and `@mote-js/conventions`
registers that plugin in the recommended stack. The `mote-sort` face stays for hosts that wire the
engine directly.

## Fixes

Both rules report under `eslint --fix`, and each owns a different kind of edit, so one pass cannot undo
the other:

- `declaration-spacing` is `fixable: 'whitespace'` — it inserts the blank line a multiline declaration
  owes its neighbour and the one after the import block, and removes the line that separates a JSDoc
  from the declaration it documents.
- `module-order` is `fixable: 'code'` — it rewrites the whole body as one fix, attached to the first
  violation of that body. Block texts (a declaration plus the comments written above it) are permuted
  while the whitespace between them keeps its shape, so the packing `declaration-spacing` accepts is
  not undone.

The ordering fix is deliberately conservative: it is skipped when a gap between two blocks holds code,
when fewer than two declarations may move, when an unranked statement stands in the way (a class, a
top-level `if` — the engine does not track what such a statement reads), and when the proposed layout
would report no fewer violations than the file does. A body the ladder cannot clean is left to a person
instead of being shuffled into a different complaint. A nested body ranks by its own canon and is never
swept up by the module-level fix.

## Building your own canon

`createScriptOrderEngine(modes, { defaultMode })` turns a registry of mode descriptors into a plugin.
A descriptor states how to rank declarations and how to name each part in a report:

```ts
import { createScriptOrderEngine } from '@mote-js/sort-core';

const myMode = {
  alphabetSkipRanks: new Set([9, 10]),
  id: 'my-mode',
  labelsByRank: { 2: 'types', 3: 'constants', 4: 'let', 5: 'state', 6: 'functions' },
  ranksByKind: { const: 3, let: 4, method: 6, reactive: 5, type: 2 },
  reactiveSubs: { computed: 2, reactive: 1, ref: 0 },
};

export const myPlugin = createScriptOrderEngine({ 'my-mode': myMode }, { defaultMode: 'my-mode' });
```

The remaining fields (`composablePattern`, `hookPattern`, `macroSubs`, `storeCallees`, `watchCallees`,
`exposeNames`, `helperTrack`, `nestedScopeDef`, `collectScopeBodies`, `typeExportedComesFirst`) are
optional recognizers; an absent field means the engine does not rank that kind at all.

For a rule that only needs part of the pipeline, the primitives stay exported as well:
`checkProgram`, `checkScope`, `checkBlankLines` (its third argument turns the reports into fixes),
`collectImportSources`, `resolveModeDef`, `declarationSpacingRule`, `UPPER_CAMEL_EXPORT_DEF`,
`UPPER_CAMEL_EXPORT_ID`.

## Options

Every value reaches a rule as its own option — the engine reads nothing from `settings`, so a
hosting stack has no invisible channel into it:

| Option | Rule | Effect |
| --- | --- | --- |
| `moduleRanks` | `module-order` | Canon id resolved in the engine's mode registry. |
| `isExecutableAfterFunctions` | `module-order` | Rank functions below top-level executable code. |
| `isFactoryRankedBeforeDerivedCamelCase` | `module-order` | Rank `const name = call()` above other camelCase data. |
| `isThrowGuardLazyConstEnabled` | `module-order` | Keep a `const` below a load-time `throw` guard that establishes its value. |
| `messagesLocale` | both | Report language, see below. |

## Report texts

Default texts are English and travel through `messageId`, so tooling can group them; `ORDER_MESSAGES`
is the table and can be reused as `meta.messages` in a rule built on the engine:

```ts
import { ORDER_MESSAGES } from '@mote-js/sort-core';

const rule = { /* ... */ meta: { messages: ORDER_MESSAGES } };

export { rule };
```

Russian reports are available per rule:

```js
export default [
  {
    plugins: { 'mote-sort': moteSortPlugin },
    rules: { 'mote-sort/module-order': ['error', { messagesLocale: 'ru' }] },
  },
];
```

## Related packages

`eslint-plugin-code-sort` publishes the ordering rules on top of this engine —
`code-sort/module-order`, `code-sort/declaration-spacing` — together with the Svelte and Vue
canons; `@mote-js/conventions` wires them into the recommended stack.
