// Линтер-стек mote-js перенесён из `site-platform`: почти весь набор ограничений доезжает как есть,
// потому что живёт в общем `@mote-js/conventions`, а не в этом файле. Сюда попадает только то, что у
// mote-js своё: вместо свелта — компоненты `.client.ts`, а обёрток `+page` нет, и их границы называет
// один вызов `createMoteJsEslintStack`.
// Игноры тоже берёт стек — он читает `.gitignore`, поэтому `dist/`, `site/`, `node_modules/` и `tmp/`
// здесь не перечислены: что Git не отслеживает, то линтер не видит. Минифицированные ассеты стек
// вычёркивает сам, их-то репозиторий как раз отслеживает.
import { createRecommendedEslintStack } from '@mote-js/conventions/eslint';
import { createMoteJsEslintStack } from 'eslint-plugin-code-sort/mote-js';

/** @type {import('eslint').Linter.Config[]} */
export default [
  // Гигиена и тип-проверки — из общего стека. Правила порядка (`code-sort/*`) включает сам стек: их шлёт
  // внешний сортировщик `eslint-plugin-code-sort`, стек регистрирует его плагин, а канон рангов по
  // умолчанию — `upper-camel-export`, так что `values` здесь не нужен.
  ...createRecommendedEslintStack({
    capabilities: { hygiene: 'recommended' },
    messagesLocale: 'ru',
    rules: {
      // Словарь ответов рамки — это `Response`: редирект, 401 и 404 loader бросает тем же объектом, который
      // вернул бы (server/handler.ts). `only-throw-error` ждёт Error и спотыкается об этот контракт; здесь он
      // объявлен руками, потому что корневой пин ниже держит слой, который ещё не берёт это на себя.
      '@typescript-eslint/only-throw-error': ['error', { allow: ['Response'] }],
    },
  }),

  // mote-js-слой сортировщика: парсер mote-js-шаблонов и порядок атрибутов (`class` → valued → boolean →
  // `data-*` → `m-*` → события) плюс реактивная ступень лестницы компонентных скриптов. Глобы намеренно
  // широкие — dogfooding накрывает и cookbook. `scriptFiles`/`templateFiles` названы явно, а не свёрнуты в
  // `include: '.'`: этот вариант приносит релиз сортировщика, который публикуется через CI репозитория, так
  // что первая волна держит `eslint-plugin-code-sort` на уже опубликованной версии.
  ...createMoteJsEslintStack({
    scriptFiles: ['**/*.client.ts'],
    templateFiles: ['**/*.html'],
  }),

  // Модуль компонента — объект по конвенции `export default { props, … }` (1.8), поэтому снимается именно
  // запрет default-экспорта, а не весь `no-restricted-syntax`: два остальных его запрета — inline
  // `export const` и стрелка на верхнем уровне — в этих файлах должны продолжать действовать.
  {
    files: ['**/*.client.ts'],
    rules: {
      'mote/no-default-export': 'off',
    },
  },
];
