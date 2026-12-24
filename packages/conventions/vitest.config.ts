import { createRecommendedVitestConfig } from './src/vitest/index.js';

/**
 * Тесты идут по исходникам, а не по `dist`: сборка не должна быть предварительным условием проверки.
 * Корень, окружение и глоб задаёт пресет — он же, что получают хосты (пакет подключает его относительным
 * путём, чтобы не разворачивать зависимость от самого себя). Отсюда только alias соседних пакетов на их
 * исходники: их exports указывают на `dist/`, а стек импортирует их как значения (нужен рантайм).
 */
export default createRecommendedVitestConfig({
  aliases: {
    '@mote-js/eslint-plugin': '../eslint-plugin/src/index.ts',
    '@mote-js/sort-core': '../sort-core/src/index.ts',
  },
  from: import.meta.url,
});
