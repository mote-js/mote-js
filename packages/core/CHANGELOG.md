# Changelog

All notable changes to `@mote-js/core` are documented here. The format follows Keep a Changelog,
and the versions follow Semantic Versioning.

## [0.4.1] - 2026-12-25

### Fixed

- `<script nomodule>` compiles. `nomodule` is a boolean attribute in the HTML spec: the rule's mirror
  dictionary held it while the compiler's tables did not, so the name tripped `isKnownDomAttribute`. Once it
  joins `BOOLEAN_ATTRIBUTES`, a bound `nomodule="{legacy}"` draws as a bare attribute the way `disabled` does.
  Covered by `template/tests/parse.test.ts` and `renderer/tests/server.test.ts`.

### Changed

- Internal fields of the signal graph read as questions: `Effect.isDisposed`, `Scope.isDisposed`,
  `Computed.isEvaluated`, `Computation.isDirty` / `isQueued` / `isRunning`. Each carries an `@internal` tag and
  no module outside the package reads them, but `Effect`, `Scope` and `Computed` are exported as types from the
  root entry, so the shipped `.d.ts` shape moves with the rename.

## [0.4.0] - 2026-12-23

### Changed

- The build moved from a per-file `tsc` emit to a rolldown bundle: three entries — `dist/index.js`,
  `dist/server/index.js`, `dist/vite/index.js` — plus shared chunks, so a module like `signals`
  ships once per package instead of once per entry. Declarations still come from `tsc`
  (`emitDeclarationOnly`), and the `exports` map is unchanged.

## [0.3.0] - 2026-12-22

### Added

- `E_CAMEL_CASE_ATTRIBUTE` — the template parser rejects a camelCase attribute name on a
  non-foreign tag: markup attributes are kebab-case, camelCase lives in `m-bind` object keys.
  Foreign contexts (`<svg viewBox>`, `<math>`) keep their spelling; directive values and
  interpolations are untouched.

## [0.2.0] - 2026-12-18

### Added

- Template compiler: parses `index.html` markup into an AST with signal-aware `{expr}` interpolation,
  `m-if` / `m-else-if` / `m-else`, `m-for` + `m-key`, `m-bind`, `m-slot`, `m-outlet`, `m-link`; rejects
  unknown `m-*` directives (`E_INVALID_DIRECTIVE`), `m-for` without `m-key` (`E_LOOP_WITHOUT_KEY`), and a
  `<button>` without `type` (`E_BUTTON_WITHOUT_TYPE`).
- Vite plugin (`@mote-js/core/vite`): transforms `.html` files into descriptor modules, generates the
  virtual `mote:routes` table from the folder layout, applies scoped-style markers (`data-m-<hash>`) to
  component stylesheets, and runs expression type-checking through the TypeScript compiler.
- Isomorphic renderer: `renderToString` (SSR) writes markup plus a hydration snapshot, `mount` (client)
  attaches reactive bindings to the server-rendered nodes; `defineComponent` and `registerComponent` for
  explicit component contracts.
- File-based hierarchical router: `createRouter`, `navigate`, `matchRoute`, `renderRoute`,
  `renderDocument`; supports nested layout levels, `params` / `url` / `data` props per level, and
  `hotRoutes` for HMR. A container without `m-outlet` when nested levels exist reports
  `E_LAYOUT_NO_OUTLET`.
- Server entry (`@mote-js/core/server`): `createHandler`, `defineLoader`, `defineMiddleware`, cookie
  parsing and serialization (`createCookieJar`, `parseCookies`, `serializeCookie`), a `node:http` adapter
  (`createNodeHandler`, `serve`, `toRequest`), and an asset reader for production static serving
  (`createAssetReader`).
- Static prerendering: `definePrerender` and `prerenderUrls` for SSG build mode.
- Scoped styles pipeline: PostCSS-based scoping via the generated `data-m-<hash>` attribute, `inlineCss`
  for critical CSS extraction, `renderStyleTags` and `collectRouteSheets` for per-route style chunking.
- Form data navigation: `mutate` alongside `navigate` for server-side form writes (step 8.5).
- Serialization helpers exported at the root entry: `encodeSnapshot` / `decodeSnapshot`,
  `encodeLoadData` / `decodeLoadData`, `renderStateScript` / `renderDataScript`, `captureState`.

### Changed

- **Breaking:** `exports` now includes `./server` and `./vite` subpaths; previously only `.` was
  available. The root entry re-exports the renderer and router; server-specific code is reachable only
  through `@mote-js/core/server` and must not be imported from a client module graph.
- `sourceMap` and `declarationMap` are now emitted at build time; `declarationMap` is disabled in
  `tsconfig.build.json` to keep the published tarball smaller (source `src/` is no longer included in
  `files`).

## [0.1.0] - 2026-12-11

### Added

- Reactive signals core: `signal`, `computed`, `effect`, `batch`, `untrack`, `createScope`, `onCleanup`.
- Error-code registry: `MoteError` with a stable `code` and details, `isMoteError` / `isMoteErrorCode`
  predicates, `ERROR_MESSAGES` lookup; codes `E_CYCLE_DETECTED`, `E_EFFECT_LOOP`, `E_NO_OWNER`.
