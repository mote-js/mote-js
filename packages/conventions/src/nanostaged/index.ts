/**
 * Biome answers an error when an explicitly passed path yields no processed file, and it skips lockfiles on
 * its own (`package-lock.json`, `pnpm-lock.yaml`), so a commit carrying nothing but a lockfile would fail the
 * hook over a file the stack never reads. The flag keeps that case silent; a real formatting diff still
 * blocks, and the tree-wide pass in `conventions lint` keeps its strict exit code.
 */
const BIOME = 'biome check --write --no-errors-on-unmatched';

/**
 * Markdown belongs to Markdownlint, not to Biome — `markdown.formatter` is off in the shared config. A bare
 * `markdownlint-cli2` call would lint with upstream defaults (MD013 on), so the repository's own long README
 * lines would fail the gate: the shipped baseline lives in the subcommand, along with the `ignores` that
 * spare `agents/RULES.md`. The subcommand also takes the appended paths as the whole file list.
 */
const MD_LINT = 'conventions md-lint --fix';

/**
 * The shared nano-staged preset: one entry per file kind the conventions stack lints, so the hook runs the
 * passes `conventions lint` runs, over the staged paths only. Hosts import it and append their own globs —
 * the same composition the `./eslint`, `./stylelint` and `./biome` exports use. `stylelint` stays off the
 * script globs on purpose: it parses CSS only and fails on script syntax, so a JS glob carrying it would
 * break the hook on every commit. Markup and data go to Biome alone: mote templates are already the shape
 * its HTML formatter produces, and the fixture that has to fail the compiler is valid HTML, so the pass
 * rewrites nothing it owns.
 */
const NANO_STAGED_PRESET = {
  '*.{js,mjs,ts}': ['eslint --fix', BIOME],
  '*.{json,jsonc}': [BIOME],
  '*.{yml,yaml}': [BIOME],
  '*.css': ['stylelint --fix', BIOME],
  '*.html': [BIOME],
  '*.md': [MD_LINT],
};

export { NANO_STAGED_PRESET };
