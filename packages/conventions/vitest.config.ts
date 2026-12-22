import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const here = path.dirname(fileURLToPath(import.meta.url));

/**
 * Тесты идут по исходникам, а не по `build`: сборка не должна быть предварительным условием
 * проверки. Пакетский `test` запускает их из своей папки, как в остальных пакетах монорепо.
 * Соседние пакеты alias-ятся на исходники: их exports указывают на `build/`, а стек
 * импортирует их как значения (нужен рантайм, не только типы).
 */
export default defineConfig({
  resolve: {
    alias: {
      '@mote-js/eslint-plugin': path.resolve(here, '../eslint-plugin/src/index.ts'),
      '@mote-js/sort-core': path.resolve(here, '../sort-core/src/index.ts'),
    },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    testTimeout: 30_000,
  },
});
