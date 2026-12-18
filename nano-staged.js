/** @type {import('nano-staged').Configuration} */
export default {
  '*.{js,ts,svelte}': ['eslint --fix', 'stylelint --fix', 'biome check --write'],
  '*.css': ['stylelint --fix', 'biome check --write'],
  '*.json': ['biome check --write'],
};
