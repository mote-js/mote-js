import { defineConfig } from 'vitest/config';

/**
 * Тесты идут по исходникам, а не по `dist`: сборка не должна быть предварительным
 * условием проверки. Пакетский `test` запускает их из своей папки.
 */
export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
});
