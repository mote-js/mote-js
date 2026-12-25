// Линтер-стек mote-js перенесён из `site-platform`: почти весь набор ограничений доезжает как есть,
// потому что живёт в общем `@mote-js/conventions`, а не в этом файле. Сюда попадает только то, что у
// mote-js своё: вместо свелта — компоненты `.client.ts`, а обёрток `+page` нет, и их границы называет
// один вызов `createMoteJsEslintStack`.
// Игноры тоже берёт стек — он читает `.gitignore`, поэтому `dist/`, `site/`, `node_modules/` и `tmp/`
// здесь не перечислены: что Git не отслеживает, то линтер не видит. Минифицированные ассеты стек
// вычёркивает сам, их-то репозиторий как раз отслеживает.
import { createRecommendedEslintStack, createUntypedTailLayer } from '@mote-js/conventions/eslint';
import { createMoteJsEslintStack } from 'eslint-plugin-code-sort/mote-js';

/** @type {import('eslint').Linter.Config[]} */
export default [
  // Гигиена и тип-проверки — из общего стека. Правила порядка (`code-sort/*`) включает сам стек: их шлёт
  // внешний сортировщик `eslint-plugin-code-sort`, стек регистрирует его плагин, а канон рангов по
  // умолчанию — `upper-camel-export`, так что `values` здесь не нужен.
  ...createRecommendedEslintStack({
    capabilities: { hygiene: 'recommended' },
    messagesLocale: 'ru',
  }),

  // mote-js-слой сортировщика: парсер mote-js-шаблонов и порядок атрибутов (`class` → valued → boolean →
  // `data-*` → `m-*` → события) плюс реактивная ступень лестницы компонентных скриптов. Глобы широкие —
  // dogfooding накрывает и cookbook, и `packages/*/src`, — поэтому `include: '.'` открывает их от корня
  // репозитория; тот же слой разрешает брошенный `Response` и выдаёт default-экспорт модулю компонента
  // через `ignore` правила `mote/no-default-export`, так что повторять их руками здесь не нужно.
  ...createMoteJsEslintStack({ include: '.' }),

  // Замыкает стек слой без тип-правил: чужой слой вправе назвать тип-правило без `files`, а
  // `eslint.config.js` читается без `projectService` — тип-правило на таком файле валит весь прогон
  // (`Error while loading rule …`), а не одну проверку. В flat config побеждает последний совпавший блок,
  // поэтому порядок и обязателен: свои исключения хост добавляет до этой строки.
  createUntypedTailLayer(),
];
