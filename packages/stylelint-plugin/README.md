# @mote-js/stylelint-plugin

BEM and stylesheet-hygiene rules for [Stylelint](https://stylelint.io/), plus a config factory that
turns them on together with the shared standard and property-order presets.

## Namespace

All rules of this package live under `mote-css/*`. A rule id is `<namespace>/<rule>`, and the
namespace is the key the config registers the plugin under:

```js
export default [
  {
    files: ['**/*.css'],
    plugins: ['@mote-js/stylelint-plugin'],
    rules: {
      'mote-css/no-px-units': true,
    },
  },
];
```

## Rules

| Rule | Reports |
| --- | --- |
| `mote-css/block-matches-component` | a block selector that does not match the component slug of the directory it lives in |
| `mote-css/block-vars-cssdoc` | a block custom property without an `@cssprop` entry above the base selector, and malformed, undocumented or unused entries |
| `mote-css/no-block-as-element` | a block and its own element class on the same node |
| `mote-css/no-block-var-declarations` | a block declaring a custom property it should only consume through `var(--…, <fallback>)` |
| `mote-css/no-foreign-block-selectors` | a selector styling a block the file does not own, including platform blocks in vendor styles and the other way round |
| `mote-css/no-nested-global-attribute-selectors` | a bare attribute selector nested under `:global(…)` instead of `&:global([attr])` |
| `mote-css/no-px-units` | a `px` length outside the allowed uses (`html` font-size, breakpoints, 1px hairline borders, 999px pill radius) |

Every rule takes the same secondary option object.

| Option | Type | Default | Meaning |
| --- | --- | --- | --- |
| `messagesLocale` | `'en' \| 'ru'` | `'en'` | language of the reported text |

## Config factory

`createMoteCssStylelintConfig` returns a full Stylelint config: it extends
`stylelint-config-standard` and `stylelint-config-recess-order`, adds `stylelint-plugin-logical-css`,
turns on all seven `mote-css/*` rules for `**/*.css` and derives `selector-class-pattern` from the
BEM grammar.

```js
import { createMoteCssStylelintConfig } from '@mote-js/stylelint-plugin/create-config';

export default [createMoteCssStylelintConfig({ blockPrefix: 'app-', messagesLocale: 'en' })];
```

| Option | Type | Default | Meaning |
| --- | --- | --- | --- |
| `blockPrefix` | `string` | — | fixed prefix every block selector must carry |
| `ignoreFiles` | `string[]` | — | globs appended to the built-in ignore list |
| `messagesLocale` | `'en' \| 'ru'` | `'en'` | language of every rule the factory enables |

## Related packages

`@mote-js/conventions` composes this plugin together with the ESLint side; it defines no rules of its
own.
