/**
 * The shared nano-staged preset: one entry per file kind the conventions stack lints. Hosts import
 * it and append their own globs — the same composition the `./eslint`, `./stylelint` and `./biome`
 * exports use. `stylelint` stays off the script globs on purpose: it parses CSS only and fails on
 * script syntax, so a JS glob carrying it would break the hook on every commit.
 */
const NANO_STAGED_PRESET = {
  '*.{js,mjs,ts}': ['eslint --fix', 'biome check --write'],
  '*.css': ['stylelint --fix', 'biome check --write'],
  '*.json': ['biome check --write'],
};

export { NANO_STAGED_PRESET };
