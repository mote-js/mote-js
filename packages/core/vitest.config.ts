import { defineConfig } from 'vitest/config';

/**
 * Тесты идут по исходникам, а не по `dist`: сборка не должна быть предварительным
 * условием проверки. Пакетский `test` запускает их из своей папки.
 */
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/tests/**/*.test.ts'],
    // Проверка типов поднимает Language Service на каждый тест: пяти секунд по умолчанию на это
    // не хватает, и на нагруженной машине тест падает по таймауту.
    testTimeout: 30_000,
  },
});
