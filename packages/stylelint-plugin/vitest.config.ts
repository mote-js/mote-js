import { defineConfig } from 'vitest/config';

/**
 * Тесты stylelint грузят собранный плагин по пути (`../build/index.js`), поэтому
 * пакетский `test` сначала прогоняет `tsc -p tsconfig.build.json`, затем `vitest run`.
 */
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.js', 'tests/**/*.test.ts'],
    testTimeout: 30_000,
  },
});
