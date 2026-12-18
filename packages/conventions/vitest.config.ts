import { defineConfig } from 'vitest/config';

/**
 * Тесты идут по исходникам, а не по `build`: сборка не должна быть предварительным условием
 * проверки. Пакетский `test` запускает их из своей папки, как в остальных пакетах монорепо.
 */
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    testTimeout: 30_000,
  },
});
