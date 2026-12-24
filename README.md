# Mote JS

Лёгкий веб-фреймворк: сигналы, изоморфный рендер без виртуального DOM, файловый роутер, SSR/SSG на Vite.

Репозиторий публикует пять пакетов скоупа `@mote-js`. npm-организация и GitHub-организация — обе `mote-js`, репозиторий — `mote-js/mote-js`.

## Структура

- `packages/core` — сам фреймворк, `@mote-js/core` с подпутями `./server` и `./vite`. Модули (`signals`, `renderer`, `router`, `server`, `vite`) — папки внутри пакета, отдельных пакетов под них не заводится.
- `packages/sort-core` — `@mote-js/sort-core`, фреймворк-нейтральный движок упорядочивания и примитивы для авторов правил; сами правила порядка (`code-sort/module-order`, `code-sort/declaration-spacing`) шлёт внешний сортировщик `eslint-plugin-code-sort`.
- `packages/eslint-plugin` — `@mote-js/eslint-plugin`, `mote/*` hygiene-правила (`boolean-flag-naming`, `forbidden-filename-patterns`, `no-class-suffix-identifier`, `void-requires-catch`) и фабрика `createMoteEslintStack`.
- `packages/stylelint-plugin` — `@mote-js/stylelint-plugin`, `mote-css/*` правила BEM и фабрика `createMoteCssStylelintConfig`.
- `packages/conventions` — `@mote-js/conventions`, композитор: пресеты `./eslint` / `./stylelint` / `./postcss` / `./biome` / `./markdownlint` / `./vitest` / `./vscode` / `./nvmrc` / `./rolldown`, база `./tsconfig.base.json`, `./agents/RULES.md`, бинарь `conventions` (`lint`, `md-lint`, `build-pages`, `renew`, `setup-agents`, `setup-hooks`, `setup-nvmrc`, `setup-vscode`). Сам правил не содержит — только собирает чужие.
- `tooling` — приватный тулинг (`@mote-js/tooling`): скрипты репозитория (генерация справочника правил, публикация). В реестр не идёт; воркспейс лежит в корне, а не в `packages/`, и проходит те же гейты — lint и typecheck.
- `examples/cookbook` — приватный пилот на воркспейсе: кулинарный блог с публичной частью (SSG, `og:`-теги, JSON-LD `Recipe`, поиск по строке запроса) и админкой (сессия в middleware, CRUD через `mutate`). Строится тем же `@mote-js/core`, чем проверяется, что на фреймворке можно написать приложение, а не только пройти тесты.
- `docs/` — документация; эталон синтаксиса — `docs/template-syntax.md`.

Корневой манифест приватен: это контейнер воркспейсов, публикуется только содержимое `packages/*` под своими именами. Лицензия — MIT (`LICENSE`).

Сборка: `pnpm install`, затем `pnpm run build` / `pnpm test`. Пилот поднимается отдельно — `pnpm --filter example-cookbook run dev` (`examples/cookbook/README.md`). Node >= 24.
