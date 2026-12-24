## MOTE-JS MONOREPO — Repository-Local Rules

This file is the local half of `AGENTS.md`: `pnpm agents` (`conventions setup-agents`, run from `prepare`)
concatenates it under `packages/conventions/agents/RULES.md`. Nothing here restates the shared contract —
it records only what is true inside this repository and nowhere else.

### Repository shape

- Published: `packages/core` (`@mote-js/core`, the framework), `packages/sort-core`, `packages/eslint-plugin`,
  `packages/stylelint-plugin`, `packages/conventions`. Private: `tooling` (`@mote-js/tooling`) and
  `examples/cookbook`. The root manifest is a workspace container — never published; version, license,
  `files` and `exports` live in the package manifests.
- `docs/` is the normative Russian documentation; `docs/template-syntax.md` is the template reference the
  shared contract points at, and the only place its markup is edited. A package's own `README.md` and
  `CHANGELOG.md` stay English, as every published artifact is read from the registry.

### Workspace pins

- `linkWorkspacePackages: true` links a sibling package only when the pin equals its version exactly, so
  raising a package version requires updating every workspace pin of it in the same change — root
  `devDependencies` first, then each dependent package.
- Internal pins are registry versions, never `workspace:`, `link:` or `file:`: publication runs from the
  workspace context and the publish gate refuses a local specifier.
- `minimumReleaseAge: 0` is deliberate. The repository pins exactly and must be able to consume its own
  freshly published tooling on the same day; supply-chain protection stays in the exact pins and the
  publish gate rather than in a release-age window.
- `pnpm renew` raises external versions and keeps tool pins in step with the manifest; `--actions` adds the
  `uses:` pins of `.github/workflows`.

### Build before gates

- The root ESLint and Stylelint configs and the typecheck import the *built* output of siblings
  (`dist/index.js`, `dist/index.d.ts` — every package bundles into `dist/`, so the ignore file carries one
  line for it). On a clean checkout build first — CI does, with one
  `pnpm --filter @mote-js/<pkg> run build` step per package — otherwise `strictTypeChecked` loses every
  type and the repository drowns in `no-unsafe-*`.
- Entry points are the root scripts: `pnpm agents`, `pnpm build`, `pnpm lint`, `pnpm test`,
  `pnpm typecheck`, `pnpm renew`. Nothing bypasses `conventions lint` to call a tool directly.
- The bundling pipeline is shared too: every `packages/*/bin/build.js` takes `buildPackage`/`runTsc` from the
  `./rolldown` export of `@mote-js/conventions`, which is why `pnpm build` runs that package first and the rest
  of the workspace after it. `@mote-js/tooling` carries no builder — a private copy is what let the
  `.tsbuildinfo` invalidation and the ambient `.d.ts` mirror drift apart between repositories. A package
  resolves the export through the workspace link the root declares instead of its own `devDependency`:
  `conventions` depends on the packages, so the reverse edge would make the graph cyclic and pnpm would stop
  ordering it topologically.

### Tests

- Suites follow the shared contract with no local widening: `packages/*/<module>/tests/<module>.test.ts`, one
  flat `tests/` per product directory, no `__tests__/`. `mote/forbidden-filename-patterns` needs no host options
  here — the mote stack ships the shape and the filesystem pairing of the name on its own.
- `packages/core/src/vite/tests/fixtures/**` holds the input projects the vite suites compile; its files are
  data, not suites, and the directory stays out of both the package `tsconfig.json` and the build.

### Generated and gitignored files

- `AGENTS.md` is gitignored and rebuilt by `pnpm agents`, merging `packages/conventions/agents/RULES.md`
  with this file. Edit the two sources, never the artifact; `prepare` runs the same generation and skips it
  silently while the conventions CLI is unbuilt.
- `.gitignore` is the ignore source of truth for the linters too: the ESLint stack imports it, so
  `eslint.config.js` adds no `dist/`, `node_modules/` or `tmp/` entry of its own, and `bin/`,
  root configs and `nano-staged.js` stay linted.
