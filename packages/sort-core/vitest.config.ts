import { defineConfig } from 'vitest/config';

/**
 * Тесты идут по исходникам, а не по `dist`: сборка не должна быть предварительным
 * условием проверки. Пакетский `test` запускает их из своей папки (как packages/core).
 */
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/tests/**/*.test.ts'],
    testTimeout: 30_000,
  },
});
