import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const here = path.dirname(fileURLToPath(import.meta.url));

/**
 * Тесты идут по исходникам. `@mote-js/sort-core` alias-им на исходники движка:
 * его exports указывают на `dist/`, которого на этой стадии ещё нет, а `src/plugin.ts`
 * импортирует движок как значение (нужен рантайм, не только типы).
 */
export default defineConfig({
  resolve: {
    alias: {
      '@mote-js/sort-core': path.resolve(here, '../sort-core/src/index.ts'),
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/tests/**/*.test.ts'],
    testTimeout: 30_000,
  },
});
