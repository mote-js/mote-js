import { defineConfig } from 'vitest/config';

/**
 * Тесты stylelint грузят собранный плагин по пути (`../dist/index.js`), поэтому
 * пакетский `test` сначала прогоняет `tsc -p tsconfig.build.json`, затем `vitest run`.
 */
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/tests/**/*.test.js', 'src/**/tests/**/*.test.ts'],
    testTimeout: 30_000,
  },
});
