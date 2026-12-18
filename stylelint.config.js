// Stylelint mote-js — та же делегация в общий `@mote-js/conventions`, что и eslint/biome. Разница одна:
// у `site-platform` блоки именовались с префиксом `sp-`, у mote-js БЭМ без префикса (`recipe-card`, `site-header`),
// поэтому `blockPrefix` не передаём — остаётся чистый BEM-паттерн `selector-class-pattern`.
import { createToolingStylelintConfig } from '@mote-js/conventions/stylelint';

export default createToolingStylelintConfig({
  // Фикстуры пакетов — вход тестов vite-плагина, а не живой UI: здесь намеренно живут чужие блоки,
  // px-размеры и «грязные» селекторы, проверяющие поведение скоупинга.
  ignoreFiles: ['dist/**', 'packages/*/dist/**', 'examples/*/dist/**', 'packages/**/tests/**/fixtures/**'],
  messagesLocale: 'ru',
});
