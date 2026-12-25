## CORE-RULES — Project Architecture & Conventions

## Code Context

Use CodeGraph as the primary mechanism for navigating and retrieving relevant code.

- Start from the most specific known symbol, file, route, component, or entry point; follow dependency/call relationships outward as needed.
- Prefer CodeGraph relationships and targeted retrieval over reading unrelated files or broad repository searches.
- Retrieve only the code necessary for the current task — do not load entire files when a symbol or section suffices; expand context incrementally, never preload.
- Verify important details against the source if CodeGraph results conflict with it.

### Context Retrieval Layers

- **CodeGraph rules** (this document): Define _how_ to navigate.
- **CodeGraph MCP** (opencode): Provide _what_ relates to what. One tool: `codegraph_explore` — returns verbatim line-numbered source grouped by file, call paths, and blast radius. Treat returned source as already Read.
- **Index upkeep:** Auto-syncs (live watcher + catch-up at session start + host `postinstall` sync). Never run `codegraph sync` / `codegraph index` manually. Re-Read from source if a staleness banner appears.

## Core Philosophy

Prioritize **performance, minimal bundle size, and strict type safety**, without reinventing the wheel. Compiler-first tools over runtime-heavy abstractions. High DX, but never at the cost of shipping unnecessary JS to the client.

## Tech Stack (contract defaults)

- **Framework:** mote-js (signals + `m-` directives)
- **Language:** TypeScript (Strict mode). JSDoc — only for descriptions in TS. In plain JS (`bin/*.js`, root configs) JSDoc carries types, checked via `tsc --checkJs`.
- **Styling:** PostCSS Scoped Styles + BEM Naming Convention
- **Linting/Formatting:** Biome (formatting + `useExportsLast`) + ESLint (linting/sorting, incl. `curly`) + Stylelint (CSS/BEM)
- **Testing:** Vitest (+ component mounts when applicable)
- **Package Manager:** pnpm (`save-exact=true` — all dependencies pinned exactly, use `pnpm add -DE`, update only by explicit `pnpm update <pkg>`)
- **Git Hooks:** Husky + `nano-staged`
- **Conventions OSS:** `@mote-js/conventions`, `@mote-js/eslint-plugin`, `@mote-js/stylelint-plugin` (npm packages; this monorepo dogfoods them)

## Communication

Always reply in Russian — regardless of language of request, code, comments, or project documentation. (Agent instruction files remain in English.)
File names, identifiers, commands, code fragments — in original form. Technical terms without established Russian equivalent may be left untranslated.

## mote-js Template & Reactivity Contract

Author templates in mote-js markup (canonical reference: `docs/template-syntax.md`). Reactivity is signal-based — no runes or `:`/`@`/`v-` framework directives. A component is a folder under `src/components/` holding `index.html` (markup), `index.css` (scoped styles) and, when needed, `index.client.ts` / `index.server.ts` (logic); the files are linked implicitly by location, never imported from the markup.

- **Interpolation:** `{expr}` in text and attribute values binds reactively through signal tracking. The scope exposes `state`, `computed`, `helpers`, `constants`, `props`. Literal braces are escaped as `\{` / `\}`.
- **Signals:** state, props and stores are signals read by bare name (`{tone}`, not `{tone.get()}`); `computed` derives synchronously; `effect` runs client-only side effects (never during SSR). Read signals directly inside an effect — no local aliases.
- **Props:** declared per component; `props.title` and the bare `{title}` reach the same value. A prop may mirror a DOM attribute (`disabled`) or use `is*` / `has*` for UI/ARIA state (see Boolean naming below).
- **Flow directives:** `m-if` / `m-else-if` / `m-else`, `m-for` with a required `m-key`, `m-bind` (spread an object onto an element), `m-slot` for named slots. A directive value is a JS expression, not a template — braces and quotes stay part of the expression.
- **Events:** native attribute spelling only — `onclick`, `oninput`, `onsubmit`, `onchange`. An event is HTML, not a directive, so it carries no `m-` prefix; `data-*` remains arbitrary data.
- **Routing:** `m-outlet` marks where the next route level mounts (native tags only); `m-link` marks a client-navigated `<a>`. Each level receives the `params`, `url` and `data` props.
- **Components:** resolved from folders (`src/components/ui/button` → `<ui-button>`); tags are kebab-case, container tags strictly closed (`<my-card></my-card>`, no self-closing). An unregistered kebab-case tag is a native custom element, not an error.
- **Scoping:** component styles are scoped via the generated `data-m-<hash>` attribute, not a class — see CSS RULES.
- **Validation:** the template compiler rejects an unknown `m-*` directive (`E_INVALID_DIRECTIVE`), `m-for` without `m-key` (`E_LOOP_WITHOUT_KEY`), and a `<button>` without `type` (`E_BUTTON_WITHOUT_TYPE`); a container without `m-outlet` when nested levels exist is `E_LAYOUT_NO_OUTLET`.

## Naming & Code Style

Enforced by linter (rule in parentheses): `id-length`, `func-style`, `unicorn/filename-case`, `no-var`, `prefer-const`, `@typescript-eslint/consistent-type-definitions` (`type` everywhere; ambient declarations in dedicated `*.d.ts` trees may use `interface` via config override), `@typescript-eslint/consistent-type-imports`, `jsdoc/no-types`, `no-restricted-syntax` (no inline `export const`, no top-level arrow `const`), `mote/no-default-export` (no default export in pure TS — a framework layer grants its own component-module shape through `ignore`, never by muting the entry above), `mote/boolean-flag-naming`.

Semantic conventions:

- Boolean naming — congruent with DOM mirror prop types: (1) native attribute name on the control (`checked`, `disabled`, `required`, `multiple`, `inert`, `playsinline`, …) — bound 1:1 on `<input>` / `<textarea>` / … (double binding on `value`/`checked`, see the template contract). That set is the HTML boolean-attribute list (`BOOLEAN_DOM_MIRROR_NAMES`), and a name taken from it reads as a flag anywhere it stands: a key of an `m-bind` map or of a `setAttribute` dictionary is such a name, so attribute binding needs no separate exemption and the check never inspects the directive. (2) `is*` / `has*` — UI, headless, or ARIA mapped in the template (`isRequired` → `aria-required`; `isAnimated`, `isNonClosable`, `hasSubmitButton`, …) — `boolean`, not `HTML*Attributes`. Parent state stays `is*` / `has*`; the bind target is the native prop (`checked={isAgreed}`). (3) Never `show*` / `hide*` for boolean props, signals, or computed flags — they read like imperative actions, not state (`hasSearchNavItem`, `isCookieSettingsShown`, not `showSearch`). A predicate name — a boolean constant and a boolean-returning callable alike — is a question, so it takes a question verb: `is*`, `has*`, `can*`, `could*`, `did*`, `do*`, `does*`, `had*`, `have*`, `may*`, `must*`, `should*`, `was*`, `were*`, `will*`, `would*`. Stative aliases (`needsBinding`, `ownsData`, `fits`, `satisfiesRange`) assert instead of asking, and a bare participle, adjective or preposition (`disposed`, `visible`, `inScope`) states a condition without naming it a question: both forms are renamed (`hasBinding`, `hasData`, `isDisposed`). A declared type member is part of the contract its callers read, so its spelling follows the dictionary that declares it (`{ once, capture, passive }`, `codeSplitting`) and only the imperative `show*` / `hide*` is banned there; a destructuring shorthand (`const { codeSplitting } = options`) borrows that member's name and is checked as the member is, while an alias (`{ inline: isInline }`) introduces an author name and takes the flag rule. `BOOLEAN_QUESTION_VERB_WORDS` in `boolean-flag-patterns.js` is that set and the whole vocabulary of the type-aware check `mote/boolean-flag-naming` (route module files are exempt from renaming); `BOOLEAN_SORT_ATTRIBUTE_PATTERN` beside it answers another question — which template attributes are boolean — and stays `is*` / `has*` / native mirrors.
- CSS class strings — binding/prop/snippet parameter holding a `class` attribute value: `className`, or `{context}ClassName` when several coexist; never `{context}Class` (reads like a method name). Optional `class` prop: type as `class?: string` (`string | undefined` only, no `null`). When markup concatenates a BEM block with the prop (`class="block {className}"`), destructure as `class: className = ''` — do not duplicate the fallback in markup (`?? ''`, `|| ''`). When markup binds the prop alone (`class={className}`), leave `class: className` without a default so `undefined` omits the attribute (an empty string would render `class=""`). Forwarders may omit the default; the leaf with concatenation owns it. Functions that mutate classes keep verb names (`toggleClass`). Enforced by `mote/no-class-suffix-identifier`.
- `on*` — only when the function is a DOM event handler: signature `(event: <SpecificEvent>) => void` and passed directly to the matching attribute (`onclick`, `ondrop`, `onkeydown`, …). Not `on*` for actions without `Event` in the contract (`toggle`, `accept`, `remove`) even in `onclick` (`onclick={toggle}`, `onclick={() => remove(x)}`). No `handle*` / `*Handler` — verb for actions, `on*` for DOM handlers.
- Component callback props (not DOM): mirror headless primitive names when forwarding (`onValueChange`, `onOpenChange`); platform-owned `() => void` lifecycle callbacks may use `on<lifecycle>` (`onclose`). Internal adapter functions — verb or `sync*` (`syncBitsValueChange`, `syncOpenChange`), not `on*`.
- Exported functions: verb (`buildAssetQuery`), exceptions: `is*`, `on*` (DOM handlers only), `create*`, `render*`.
- Arrays: plural (`EXCLUDES`, not `EXCLUDE`).
- Buttons: `button` (not `btn`). DOM refs: suffix `Element` (`buttonElement`). DOM creation: `createSvgElement`.
- Unused bindings: `_` prefix.
- **Unicode:** Typographic characters (`«»`, non-breaking space (NBSP, U+00A0), em dash) as **literals** — everywhere: code, comments, template text, messages. Not HTML-entities and not `\uXXXX` escapes. NBSP is the sanctioned literal for Russian typography and MUST be used in template text; the core `no-irregular-whitespace` flags every other irregular whitespace but leaves NBSP.

## Async & Promises

- **`void` as intent marker:** Never forbid `void`; reserve it exclusively for intentional fire-and-forget promises: `void task();`. `@typescript-eslint/no-floating-promises` + `@typescript-eslint/no-misused-promises` come from the `strictTypeChecked` preset and cover TS/JS including `index.client.ts` / `index.server.ts`; template markup (`index.html`) is compiled, not type-linted, so keep async orchestration in the script modules.
- **Rejection handling is mandatory:** Every void-ed promise MUST handle rejections — chain `.catch(...)` or `.then(onFulfilled, onRejected)` (`.finally` does NOT count). A bare `void task();` over a rejecting promise is a generation bug. Enforced by the custom rule `mote/void-requires-catch`.
- **Server sensitivity:** Unhandled rejections crash Node (`--unhandled-rejections=throw` recommended) — never ship unhandled promises from `.server.ts` code paths; log-and-continue via `.catch(console.warn)` is acceptable only for non-critical side effects (analytics, vendors).

## Module Order

### Pure TS Modules (`*.ts`, `*.server.ts`, utilities)

Route/module files that are not plain scripts (`*.html` markup, `*.css` styles) are excluded — this ladder covers script modules.

1. **Imports** — `node:`/`bun:` builtins and packages first, then aliases/relative paths. Named specifiers alphabetically.
2. **Types** — `import type { … }`, then local `type` definitions.
3. **Constants** — first UPPER_SNAKE_CASE (alphabetical, no blank lines inside): immutable primaries (regexes, literal tables, frozen configs). Then an OPTIONAL group of const-bound callables — factory/wrapper results (`log`/`warn`, `debounced*`; never arrow literals) — which leads the section when no UPPER constants exist. Then camelCase data: independent bindings first (alphabetical), ONE blank line, then derived ones — a binding waits until all its dependencies are declared, alphabetical among whatever is ready.
4. **Let bindings**.
5. **Top-level executable code** (rare; an effect in components).
6. **Functions** — hoisted; sorted alphabetically. Always after all constants — never interleaved with them.
7. **Export** — one `export { … }` block at the end; alphabetically. No inline/default exports; the default-export ban is its own rule (`mote/no-default-export`), so a legal shape is exempted by path and the two sibling bans stay on.

- **UPPER_CASE for primaries is not negotiable:** lowercase «to enable `{ key }` shorthand» is forbidden — write `{ key: KEY }`.
- **Module-scope callables:** function declarations only; top-level arrow `const fn = () => {}` is forbidden (enforced by `no-restricted-syntax`). Arrows stay inside function bodies and callbacks.
- **Inside code blocks** — functions, loops, conditionals follow the same discipline: `const` bindings first, then `let`, then executable statements, with a blank line between these groups; guard clauses (early returns) may precede declarations. Nested function declarations are exempt (hoisted).
- **Group density:** ONE blank line between groups; NONE inside a group — spacing between function declarations is the only exception. Blank lines inside the executable group are developer's choice. The discipline is identical at top level and inside bodies, tests included.
- **Fail fast:** executable early-exit guards (`if (process.env.npm_config_production === 'true') { process.exit(0); }`) may precede declarations at top level and inside blocks — ordering must not delay cheap bail-outs.
- **One JSDoc = one entity:** never span a comment over several declarations — every constant must be individually hoverable.
- **Fields in types/destructuring** — not hand-sorted (token economy); `eslint-plugin-perfectionist` handles it. Agents never run `lint:fix`.
- **Enforcement:** `code-sort/module-order` and `code-sort/declaration-spacing` (shipped by `eslint-plugin-code-sort`, wired by `createRecommendedEslintStack`) drive the module ladder and spacing. Biome — imports/export tail (`declaration-spacing` raises no spacing claim on `import`, `export … from` and bare `export { … }` lines); Perfectionist — micro-sorts inside AST nodes (`sort-objects` for prop destructuring, type members, …). `perfectionist/sort-modules` and `sort-variable-declarations` are off where `code-sort/module-order` is on (stack auto-off). Template attribute order and framework-flavored script ranks ship as code-sort presets; `@mote-js/*` itself stays framework-agnostic.
- **Fixers:** `code-sort/module-order` rewrites a body as a single fix — declaration blocks permuted while the whitespace between them keeps its shape — and `code-sort/declaration-spacing` edits the blank lines it asks for. Both hold back whenever a move would drop code, block an unranked statement, or leave the violation count unchanged, so a body the ladder cannot clean reaches a person instead of being shuffled.

### Component Scripts (`index.client.ts`)

Within a component's script module a fixed ladder applies — ONE blank line between every neighbouring rung, even single-member ones:

1. **Imports**.
2. **Types** — local `type` definitions.
3. **Constants** — reactive-free only: UPPER_SNAKE_CASE (alphabetical), then camelCase (same rules as pure TS). They cannot read props/state — derive those with `computed`.
4. **Let bindings** — plain, reactive-free (rare).
5. **Props** — the declared prop bindings.
6. **State** — signal declarations (`state`); within the kind, bindings are alphabetical.
7. **Computed** — alphabetical; a binding waits for its `computed` dependencies.
8. **Effects** — top-level `effect` code.
9. **Functions** — hoisted, alphabetical; never count as dependencies.
10. **Export** — rare.

## Comments & Typing

- **Comment language:** Prose in Russian. Verbatim: type-only JSDoc tags, directives, identifiers, CLI flags.
- **No decorative comments:** No ASCII-art borders/dividers.
- **JSDoc in TS:** Human-readable descriptions only. No types (`@type`, `@param` with types, `@typedef`).
- **JSDoc in plain JS:** Carries types. Inline imports only: `/** @type {import('pkg').Type} */`.
- **Hoverable descriptions:** A descriptive comment directly above an entity declaration (function, variable, class, type/interface, member) MUST be JSDoc (`/** … */`) so it renders on IDE hover. Plain `//` stays for inline notes inside bodies, section labels, and directives.
- **CSS annotations:** Plain `/* … */`. `/** … */` is for TS/JS only — the sole CSS exception is the block cssdoc (see CSS RULES).
- **Object literals with sorted keys:** Biome `useSortedKeys` carries comments along. Never write comments describing property groups. Files with semantic key order excluded via `biome.json` override.
- **Single-line JSDoc:** `/** … */` on one line above entity. Multi-line: `/**` alone, tags on separate lines, `*/` on own line.
- **Rule-level explanations:** In config objects (ESLint rules, options), what concerns a specific entry goes into a single-line JSDoc directly above it. Plain comments only for section-level context.
- **No alignment inside comments:** Uniform `*` prefix.
- **Template literal markup:** `/* css */`, `/* html */`, `/* js */`, `/* sql */`, `/* xml */` before literals.
- **Template attribute order:** Enforced by the code-sort mote-js preset — `createMoteJsEslintStack()` from `eslint-plugin-code-sort/mote-js`, which a host spreads on top of `createRecommendedEslintStack()`: `class` → valued attributes → boolean attributes → `data-*` → `m-*` directives → events (`onclick`). Boolean attributes are classified by name regardless of whether a value is present: `BOOLEAN_SORT_ATTRIBUTE_PATTERN` from `boolean-flag-patterns.js` (native HTML booleans + `is*` / `has*` props). DOM-mirror props without `is*` use the native list.

## TypeScript Configuration

### Monorepo / package roots

Strict mode + JS type-checking. `strict`, `noUncheckedIndexedAccess`, `noUnusedLocals`, `noUnusedParameters`, `allowJs`, `checkJs`, `verbatimModuleSyntax`, `moduleResolution: "bundler"`, `isolatedModules`, `noEmit` where applicable.

- **Product code:** `packages/*/src/**` (ESLint/Stylelint plugins, CLI).
- **Docs site (this repo):** root `src/` (routes and lib).
- **Plain JS entrypoints:** root `bin/**`, package `bin/**`, config files — explicitly listed in `include` when type-checked.

### Consumer hosts

Hosts import `@mote-js/conventions/eslint`, `/biome`, `/stylelint`, `/vitest`, etc., and add thin local overrides. A lint config is thin by contract: the shared stack carries the rules, the plugins and the ignore layer, and the host file keeps only what genuinely differs there. Ignores come from the repository `.gitignore` — `createRecommendedEslintStack()` reads it, and the Markdown baseline switches on `markdownlint-cli2`'s own `gitignore` option — so a host never lists `dist/`, `site/`, `node_modules/` or `tmp/` of its own, and a host that only restates the baseline needs no `.markdownlint-cli2.jsonc` at all. The ordering canon belongs to the stack too: it puts `code-sort/module-order` and `code-sort/declaration-spacing` on at `error`, so a plain host `eslint.config.js` is a spread of `createRecommendedEslintStack()` and names those rules only to change a severity. The same holds for the other two configs a package repeats word for word — `./tsconfig.base.json` carries the Node/ESM `compilerOptions`, `./vitest` the root, environment, test glob and timeout — a consumer extends or calls them and layers only its own difference (`types`, `allowJs`, `include` globs, source aliases). The editor layer works the same way: `conventions setup-vscode`, wired into `prepare`, converges `.vscode/settings.json` and `.vscode/extensions.json` onto the shipped `./vscode/settings` and `./vscode/extensions` layers — shared values and nested blocks win, string lists such as `eslint.validate` and `recommendations` are unioned, keys the shared layer never names survive as written — so a repository commits the file but authors only the part that belongs to its stack (`stylelint.validate`, a framework's formatter, a vendored schema) rather than forking the formatter block. The command closes by running the host's own Biome over both files: the serializer puts every list item on a line of its own while the formatter folds a short one back into the line of its key, and because `prepare` rewrites a clean checkout, where no `--fix` pass follows, the tool that decides the layout has to be the last one to touch the file. The Node pin travels the same way: `./nvmrc` names the major the stack is tested on, `conventions setup-nvmrc` writes it into the host's tracked `.nvmrc` (the file `setup-node` reads before anything is installed, so a link or an install-time generation would arrive too late) and reports an `engines.node` naming a different major — the supported range of a published package stays the host's own declaration. The bundling pipeline travels the same road: `./rolldown` carries `buildPackage()` and `runTsc()`, a host's `bin/build.js` passes its own entries, externals and ambient `.d.ts` copies, and `conventions build-pages` renders the Pages source into `site/` from the `site` block of the manifest — `dist/` is the bundle everywhere in the family, which is why the generated site never shares that directory — keeping a private copy of the pipeline is how a repository drifts (the `.tsbuildinfo` invalidation reached one copy only, the ambient mirror another); the host declares `rolldown` and `typescript`, which the export takes as optional peers, because a consumer that only imports a config has no business installing a bundler. Nor does a host ignore a source it owns: `bin/`, `eslint.config.js` and `nano-staged.js` are linted, the stack only switches the type-aware rules off for the plain-JS ones. They MUST declare peers that configs resolve (`typescript`, `eslint`, …) as direct dependencies — no phantom imports. Host `tsconfig` may layer `compilerOptions` only; do not copy monorepo path mappings blindly. Every file above is derived from the installed copy of the package, so a host regenerates it after the copy moves: `conventions renew` re-runs the generators when its `node_modules/@mote-js/conventions` version changed during the pass, and `conventions setup-agents` (exposed as `pnpm agents`) is the way to force one. A derived file stays out of Git — an artifact a repository tracks keeps the text of the release that wrote it, and a bump no install followed leaves no diff to show the drift.
- **Typed rules need the tail layer:** the stack ends with `createUntypedTailLayer()` — type-aware rules off for the files it reads without a `tsconfig` project (`**/*.config.*`, `**/bin/**/*.js`, `nano-staged.js`, `**/*.d.ts`) and for the virtual path of every Markdown fence (`**/*.md/**`). A host that spreads a foreign layer after the stack repeats that call last: a foreign layer may name a type-aware rule with no `files`, and flat config lets the final matching block win, so a typed rule reaching a projectless file aborts the whole run (`Error while loading rule …`) instead of one check. The glob list belongs to the stack — never restate it in a host. The two framework exceptions belong to the sorter's own layer: `createMoteJsEslintStack()` (the `./mote-js` subpath of `eslint-plugin-code-sort`) names the thrown `Response` over the typed sources it is declared for and grants the component-module `export default` through `ignore`, and it takes a single `include` (a workspace host passes `'.'`) in place of the `scriptFiles`/`templateFiles` pair — so a host config states neither exception and carries no `rules` block of its own.

Declaration merging requires `interface` — allowed in dedicated ambient folders via scoped ESLint override; everywhere else use `type`.

## CSS RULES — Agent Contract

Strictly avoid atomic CSS (Tailwind, UnoCSS) and utility classes.

- **Paradigm:** Native CSS (PostCSS, scoped via the `data-m-<hash>` attribute). BEM: 1 Component = 1 Block (`.block`, `__element`, `--modifier`). The leading block slug matches the component name in kebab-case (`src/components/close-button/index.css` → `close-button`, or a named sheet `Dialog.css` → `dialog`; multi-block files prefix suffix blocks with the same slug: `select-trigger`, `select-content`). Enforced by `mote-css/block-matches-component` (global sheets `global.css` / `*.global.css` exempt).
- **Structure:** Max ~300–500 lines per component. Media queries next to entity.
- **Fluid-first:** Base styles fluid (`clamp()`, percentages, `fr`/`auto`). Breakpoints only for qualitative layout changes. Base for ≥360px; `--below-xs` is degradation fallback.
- **PostCSS:** `postcss-nesting` → `postcss-custom-media` → `postcss-url` → `autoprefixer` (see `@mote-js/conventions/postcss` preset).
- **Custom media:** Bootstrap-style grid via shared custom-media tokens; prefix notation: `--<name>` (min-width), `--below-<name>`, `--only-<name>`.
- **Forbidden:** CSS generation (loops/DSL), complex transforms.
- **Modern CSS:** `:is()`, `:where()` (preferred), `color-mix()`, CSS variables. `:has()` point-wise only. No PostCSS color plugins.
- **BEM Isolation:** Only own block's classes in a block file. No bare tag selectors, no global typography, no external margins on blocks. A DOM node must not carry both a block class and an element class of the same block (e.g. `class="multi-select multi-select__control"` or `.multi-select.multi-select__control` — use `.multi-select` on the root instead). Enforced by `mote-css/no-block-as-element`. Selectors must not reference BEM blocks defined in other component files — even via a global selector or descendant combinators; customize nested controls only through cascaded tokens (`--form-*`) or the child's own `--<block>-*` API. Platform/vendor style patches must not reference foreign BEM blocks — integration via CSS custom properties. Enforced by `mote-css/no-foreign-block-selectors`.
- **Multi-block components:** When wrapping third-party UI primitives, each primitive becomes a separate BEM block — not an element of the wrapper block. Wrapper block styles use scoped selectors; third-party block styles target their own kebab-case block. Template `class` on third-party components uses kebab-case block names (e.g., `class="dialog-overlay"`), not BEM-continuation (`class="dialog__overlay"`). **Global selectors + data-attributes:** do not nest a bare `&[attr]` inside a `:global(…)` wrapper — it yields a fragile, reversed-order selector the checker flags as unused. Prefer `&:global([attr])` under a global block root or a flat global `.block[data-attr]`. Enforced by `mote-css/no-nested-global-attribute-selectors`.
- **External variables contract:** A component consumes its own API exclusively through `var(--<block>-<prop>, <fallback>)`; declaring block-prefixed custom properties on selectors is forbidden (dynamic internal values come from template `style:` bindings). Enforced by `mote-css/no-block-var-declarations` + `mote-css/block-vars-cssdoc`.
- **Block cssdoc:** Own-API variables are documented in a `/** … */` cssdoc block directly above each base block selector (multi-block files — one cssdoc per kebab-case block): `@cssprop [{<type>}] --<block>-<prop> — Russian description [<fallback>]`. Entries sorted alphabetically by name. Platform tokens and template-set variables are NOT documented. This is the ONLY `/** … */` allowed inside a stylesheet.
- **Form tokens (`--form-*`):** Shared contract for text-like controls; components consume `--form-background`, `--form-border-color`, `--form-border-width`, `--form-color`, `--form-focus-outline`, `--form-focus-outline-offset`, `--form-padding-x`, `--form-padding-y`, `--form-radius`. Consumed tokens are NOT documented in block cssdoc.
- **Checker tokens (`--checker-*`):** Shared contract for checkbox/radio/switch styling via `--checker-*` tokens. Consumed checker tokens are NOT documented in block cssdoc.
- **Buttons:** Every `<button>` must declare an explicit `type` (`type="button"` or `type="{…}"`). The template compiler rejects a `<button>` without `type` (`E_BUTTON_WITHOUT_TYPE`); a tag carrying `m-bind` is skipped, since `type` may arrive with the other spread attributes.
- **Nesting:** Own BEM blocks/elements stay flat: block/element rules are never nested — `&__element` is forbidden; an element is an independent entity.
- **States:** Pseudo-class and pseudo-element states nest INTO their base or modifier rule (`&:hover`, `&::backdrop`); shared blocks may group as `&, &::backdrop {}`.
- **Modifier placement:** Only a modifier styling several ELEMENTS is extracted below the base as `.block--modifier {}` (never `&--`) with modified-element styles nested inside it.
- **Units:** `rem` for scalable sizes, `px` for `html { font-size }` and breakpoints. Zero: `0`. Hex: `#rrggbb` / `#rrggbbaa` only. Custom properties alphabetically (without `--`).
- **Property order:** `stylelint-config-recess-order` (positioned layout → display/flex/grid → box model → typography → interaction → background/border → transitions). NOT Biome `useSortedProperties` (it silently skips unknown properties).
- **Priority:** Readability → Predictability → Ease of debugging → DX → Micro-optimizations.

## Architecture & Repositories

**npm workspaces monorepo** — the framework and the lint tooling ship from one repository.

| Package                     | Role                                                                                    |
| --------------------------- | --------------------------------------------------------------------------------------- |
| `@mote-js/core`             | the framework: signals, isomorphic renderer, file-based routing, SSR/SSG on Vite        |
| `@mote-js/tooling`          | repository-internal scripts (private, never published)                                  |
| `@mote-js/sort-core`        | the ordering engine behind `code-sort/module-order` and `code-sort/declaration-spacing` |
| `@mote-js/eslint-plugin`    | the `mote/*` hygiene rules; `createMoteEslintStack` factory                             |
| `@mote-js/stylelint-plugin` | the `mote-css/*` BEM/cssdoc rules; `createMoteCssStylelintConfig` factory               |
| `@mote-js/conventions`      | the composer: presets, the `conventions` CLI, this `agents/RULES.md` — ships no rules   |

- **Product TypeScript:** `packages/*/src/`
- **Namespaces:** a rule id carries the package that implements it — `mote/*`, `code-sort/*`, `mote-css/*`. A composing package never re-registers a foreign rule under its own prefix.
- **Ordering rules:** `code-sort/module-order`, `code-sort/declaration-spacing`, Svelte and Vue orderings live in the separate `eslint-plugin-code-sort` repository, which consumes `@mote-js/sort-core`; `@mote-js/*` itself stays framework-neutral.
- **Hosts:** Consumer repos install the packages and wire `eslint.config.js` / `stylelint.config.js` / `biome.json` through subpath imports (`@mote-js/conventions/eslint`, …), then run `conventions setup-agents` to merge these rules with a local `agents/RULES.md`.

### Rendering Mode (mote-js hosts)

Hybrid: MPA (SSR for SEO/FCP) on first load, SPA (client-side router) on subsequent navigations.

### Server / Client Boundary

`index.server.ts` / `.server.ts` — NEVER importable from the client. Server-only modules stay behind the route handler and server hooks; the client bundle cannot reach them. Never pass server-only data through `load` return values.

### Platform hosts (product layer)

Full product platforms (e.g. shared UI libraries with junction distribution) add database ORM, i18n, headless UI peers, WYSIWYG content CSS, icons, deployment, and host-specific CI on top of this OSS contract. Those flows live in the platform repository — adopt the same naming, module order, BEM, and lint honesty rules here; do not duplicate product-only setup in agent rules for every host.

#### Phantom Dependencies (Forbidden)

`conventions lint` resolves tools from installed peers. Every imported package must be a direct dependency in the consumer `package.json`. No hoisting surprises.

## Testing Strategy

### Scope — Unit Only (Current Phase)

- **Test:** Zod schemas (where used), utility functions, business rules, rule implementations; UI components via mounts when applicable.
- **Do NOT test:** route `load` actions, framework internals, duplicated shared checks.
- **Layout:** One `tests/` directory per product directory (sibling to prod files), flat inside it — `dir/module.ts` → `dir/tests/module.test.ts`. No nested `tests/tests/`, no co-located `module.test.ts` beside `module.ts`, no `.spec.ts`, no `__tests__/`. The name must point at something real next to the folder: `dir/tests/module.test.ts` asks for `dir/module.ts`, `dir/module/index.ts`, or — when the directory itself is called `module` — its `index.ts`. A dotted suffix narrows a suite to one aspect of that module (`dir/styles.ts` → `dir/tests/styles.plugin.test.ts`) instead of inventing a second module name, and a suite named after its own directory (`dir/tests/dir.test.ts`) covers the directory: it needs production modules inside it, not a barrel written to satisfy a lint rule. The mote stack ships the check as `mote/forbidden-filename-patterns` (`allow: ['**/tests/*.test.ts']`, `forbid: ['**/*.spec.ts', '**/*.test.ts']`, `requiresModulePair: true`) — the globs pin the shape, the pairing pins the name to the filesystem. Cross-cutting suites without a single parent module live in the repo-root `tests/*.test.ts`; the pairing rule leaves that directory alone.
- **Imports:** From `tests/` to sibling prod code — relative (`../module`). Cross-module — package imports or path aliases. Relative imports in TS are ALWAYS extensionless (`moduleResolution: "bundler"`); explicit extensions only in plain-Node entrypoints (`bin/*.js`, root configs).
- **Component / jsdom:** Mount components through the framework's client API when testing them. Jsdom for `**/tests/**/*.client.test.ts` (per-file `// @vitest-environment jsdom`).
- **Distribution:** Vitest config from tooling or local `vitest.config.ts`; the `@mote-js/conventions/vitest` preset takes `**/tests/**/*.test.ts`, a host that runs from a package folder narrows it to `src/**/tests/**/*.test.ts`. Future npm `files` globs MUST exclude `**/tests/**` from publishable artifacts.
- **Style:** `describe` / `it` in Russian. Mock external APIs (`vi.stubGlobal('fetch', …)`). Do NOT mock pure functions.
- **Relaxations (test files only):** the stack turns off `@typescript-eslint/explicit-function-return-type`, `@typescript-eslint/require-await` (a double mirrors a contract the code under test suspends), `id-length`, and `unicorn/consistent-function-scoping` (a helper written inside a `describe` belongs to the fixture it serves, not to module scope); `no-restricted-syntax` keeps only the two export bans, so a test helper may stay an arrow `const`. Everything else stands: module order, declaration spacing, naming, and the complexity ceiling apply to a test exactly as to product code.

## Code Quality & Tooling

- **Formatting:** Biome (indent from `.editorconfig` through `useEditorconfig`, single quotes, 120 line width). `html.experimentalFullSupportEnabled: true` formats `index.html` templates. The Markdown formatter is off: it re-indents code fences and lifts trailing comments onto their own line, so prose belongs to `md-lint` alone.
- **Biome rule groups:** Explicit rule object keeps recommended rules unless `"recommended": false` is added.
- **Linting:** ESLint (flat config) + `eslint-plugin-perfectionist` + `eslint-plugin-unicorn` + `eslint-plugin-jsdoc` + `eslint-plugin-unused-imports` + `@mote-js/eslint-plugin` (the `mote/*` hygiene rules) + `eslint-plugin-code-sort` (the `code-sort/*` ordering rules). Runs with `--no-error-on-unmatched-pattern`. In `conventions lint`, linters (ESLint → Stylelint → Markdown) run before Biome — formatter always last, then the read-only path pass and the typecheck.
- **Module paths:** `conventions path-lint`, run as the `Paths…` stage of `conventions lint`, requires every relative module specifier of a repository file to resolve on disk. It collects specifiers from the parse tree (`import`, `export … from`, `import()`, `require`, `vi.mock`), so a path inside a comment or inside a code sample held in a string is not a finding, and it takes its file list from Git, so generated folders are absent by the same rule that keeps them out of `git status`. Build output (`dist/`, `build/`), a query, a glob or a fragment (`./data.json?raw`) never fails the pass. The stage exists for the suite-and-fixture move: a fixture left with the old depth loses its import silently — no module, no scope, and the type-check reports nothing about the file it never read, so the suite turns red later, without a name to the cause.
- **Type-check:** `tsc` via package `typecheck` script; the mote-js template compiler type-checks markup separately. The gate is embedded in `conventions lint` — and with it in `lint:fix`: after the linters and the formatter the host's own `typecheck` script runs, but only when lint came back clean (fail-fast), because a type error reported against a tree the linters still want to rewrite describes code that is about to move. Biome is last among the tools that rewrite files for the same reason — the mutating linters above it leave edits the formatter has to normalize, and only after that do the read-only passes see the tree the commit will hold. CI gates on `pnpm lint` alone; no repository of the family carries a separate Typecheck step.
- **CSS Linting:** Stylelint + `stylelint-config-standard` + `stylelint-config-recess-order` + `stylelint-plugin-logical-css` + `@mote-js/stylelint-plugin` (the `mote-css/*` rules).
- **Pre-commit:** Husky + `nano-staged` automate formatting/linting and type-checking on commit where configured.
- **Tool output language:** User-facing tool messages in English (EN).
- **Markdown Linting:** `conventions md-lint` (`markdownlint-cli2`; baseline options from `@mote-js/conventions/markdownlint`, which reads the repository `.gitignore` and keeps only tracked fragments in `ignores`; a host's own `.markdownlint-cli2.jsonc` overrides rule by rule and exists only where a rule genuinely differs).
- **Editor:** `.editorconfig` (two-space indent, LF, UTF-8, final newline, trimmed trailing spaces) — the single source Biome reads via `useEditorconfig`.
- **Node:** `>=24 <25` — `engines.node` in `package.json` is the support declaration, while `.nvmrc` is a projection of the pin `@mote-js/conventions` ships (`./nvmrc`): `conventions setup-nvmrc` copies it in `prepare` and warns when the two name different majors, while `engine-strict=true` in `.npmrc` makes the range binding for installs. The file stays tracked and is never a symlink into `node_modules/` — `actions/setup-node` and the version managers read it before any install exists to generate it, and Git for Windows turns an unmaterialized symlink into a path string the action would parse as a version. CI asserts the committed copy right after install (`conventions setup-nvmrc` followed by `git diff --exit-code -- .nvmrc`), so a pin raised in the package cannot leave a runner on a Node the repository no longer supports.
- **NO Custom Scripts:** for linting, formatting, or AST manipulation.

## Agent Workflow

Agents MUST NOT run `lint:fix` or full lint. IDE handles incremental linting on save. Agents MAY run type-check on changed files only (`pnpm typecheck`). Developers run `conventions lint --fix` before commit.

## Git & Workflow

- **Do not execute** `git add`, `git commit`, `git push` without explicit user request.
- Commits and PRs — only upon explicit request.
- **Git index (staging area):** ignore it without explicit request. Judge state by working tree only (`git status`, `git diff`). Never run index operations on your own.
- **Tool folders ignore themselves:** where a generated tool folder ships its own `.gitignore` — `.codegraph/` writes `*` plus `!.gitignore`, `.serena/` writes `/cache`, `/memories` and `/project.local.yml`, `.husky/_/` writes `*` — the repository root file stays silent about it: the folder is committed holding only that ignore file, so a machine's cache never needs a second list to keep it out of Git.
- **A root pattern needs a producer:** the repository `.gitignore` carries only paths something in the repository actually writes — the bundle in `dist/`, the Pages source in `site/`, a lockfile, a scratch dir, the `*.tsbuildinfo` stamp `tsc -b` leaves beside its project — alongside the defensive entry for a file a developer creates by hand and must never commit (`.env`). A folder no script, tool or CI step ever creates stays off the list: an ignore without a producer is noise that outlives the thing it once excluded.

### Pre-commit Hook (Husky + nano-staged)

Where enabled: the scaffolded hook runs `nano-staged` by its bare name — the husky stub prepends `node_modules/.bin` to `PATH`, so the local bin resolves without a wrapper, and `npx` is the wrapper that can miss that bin, exit with code 0 and leave the commit unlinted. `conventions setup-hooks [dir]` is re-runnable: it scaffolds a missing hook, converges the body an earlier release wrote, leaves a host-authored one exactly as the repository keeps it, and skips a repository whose root manifest names no `husky` and which holds no `.husky/` — which is what lets a host wire the command into `prepare` without it inventing hooks on every install. Git runs the hook from the top of the worktree, so `husky` and `nano-staged` are `devDependencies` of the workspace root manifest — an install nested on one package puts its bin in that package only. `nano-staged` executes per matched glob: ESLint `--fix` → Stylelint `--fix` → Biome `check --write` (formatter last), and the preset holds an entry for every kind `conventions lint` reads — scripts, CSS, markup, JSON/JSONC, YAML, Markdown. Biome runs with `--no-errors-on-unmatched`: it skips lockfiles by name and refuses an explicit list that processed nothing, so a commit carrying only a lockfile would fail the gate over a file the stack never reads. Markdown goes through `conventions md-lint`, where the shipped baseline lives, and takes the staged paths as its whole file list — a bare `markdownlint-cli2` would lint with upstream defaults, MD013 on, and `--fix` would reach documents the commit does not carry. If successful, the full type-check runs when applicable. `conventions lint` ends with the path pass and then a typecheck through the manager its lockfile names (pnpm, npm, yarn or bun).

### tmp/ (Temporary Files)

One-off scripts/drafts — **only** in `tmp/` at repo root. Contents in `.gitignore`. Delete after task. Do not modify others' files.

## Conventions OSS Distribution

Versioned via git tags + GitHub Releases. Packages publish to npm (or install via git) with `files` excluding `**/tests/**`. Docs site deploys separately (static adapter). `CHANGELOG.md` — Keep a Changelog, SemVer.

## Anti-Patterns & Strict Rules

- **NO** atomic CSS; legacy (non-signal) template syntax; writable stores for new code; JSDoc for types in TS; Prettier; Docker as default deploy; Yarn; Bun as Runtime; Node Test Runner.
- **NO** description text in `eslint-disable` lines, EXCEPT non-obvious suppressions — those carry a short prose comment (same line or above). Prefer config overrides for recurring cases over scattered inline disables.

### Lint honesty

- Product code (`packages/*/src/**` in this monorepo; `src/**` for app code on hosts) MUST stay under strict rules. Passing lint by silence is forbidden.
- **Thresholds before suppressions:** a `complexity`, `max-depth`, `max-params` or `no-negated-condition` complaint is answered by decomposing the code — extract a helper, replace an if-chain with a table, invert a guard — not by raising the number. Moving a ceiling is a standard change: it lands in `packages/conventions/src/eslint/recommended-stack.ts` with its reason, and this document records it.
- Committed `'off'` in flat config is an **allowlist**: tool delegation (Perfectionist import/export sorts off → Biome + `mote/*` and `code-sort/*`), file-class exceptions (`**/*.test.ts`, `bin/**`, `lint/**`, markdown fences, declaration `.d.ts`, rule-engine internals), and documented staged gaps. A high count of `'off'` does **not** justify adding more.
- **NO hand-rolled ignore lists** in a host lint config: the repository `.gitignore` is the ignore source of truth, the ESLint stack imports it and markdownlint-cli2 reads it natively. A path is ignored only where Git already hides it; an `ignores` entry that restates a generated folder, or that hides a tracked source (`bin/**`, a root config) from linting, is a bug in the config rather than a rule exception.
- **Agents MUST NOT** (without explicit user approval): `eslint-disable*`, `biome-ignore`, `stylelint-disable`, new `rules: { …: 'off' }` / ignores in ESLint, Biome, or Stylelint, or tsconfig tweaks whose only purpose is to silence lint/typecheck. Fix the code first.
- **Maintainers** may add a scoped config override only with an inline comment in `eslint.config.js` (why + which paths) and, if policy-level, a line in this subsection; then run `conventions setup-agents` to refresh root `AGENTS.md`.
- **NO Phantom Dependencies:** Every imported package must be a direct dependency. No hoisting.
- **NO Transitive Framework Dependencies:** mote-js/TypeScript MUST be direct where the toolchain touches them.

## Markdown Rules

`conventions md-lint`. List: dash + space, explicit numbers, 2-space nesting. Headings/lists separated by one blank line. No `---` rules. Tables only for >2 columns with intersections.

## Output Formatting Rule

When output is meant to be saved as a file, wrap in 5 backticks + `text`. Short inline answers do not need wrapping.

## Agent Rules Language

All agent rules (this document and similar) are **always in English (EN)**. Do not translate.

## AGENTS.md Is a Generated Artifact

`AGENTS.md` is **generated** by `conventions setup-agents`, merging this file with the repo’s local `agents/RULES.md`. Never edit `AGENTS.md` directly. Edit sources, then regenerate.
