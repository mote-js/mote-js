# Mote JS

Лёгкий веб-фреймворк: сигналы, изоморфный рендер без виртуального DOM, файловый роутер, SSR/SSG на Vite.

Публикуется один пакет — [`@mote-js/core`](https://www.npmjs.com/package/@mote-js/core). npm-организация и GitHub-организация — обе `mote-js`, репозиторий — `mote-js/mote-js`.

## Структура

- `packages/core` — единственный публикуемый пакет: `@mote-js/core`, `@mote-js/core/server`, `@mote-js/core/vite`. Модули (`signals`, `renderer`, `router`, `server`, `vite`) — папки внутри него, создаются на своём шаге плана. Шаг 2 (сигналы) реализован.
- `packages/tooling` — приватный тулинг (`@mote-js/tooling`): линтеры, генерация справочника правил, публикация. В реестр не идёт.
- `docs/` — документация; эталон синтаксиса — `docs/template-syntax.md`.

Корневой манифест приватен: это контейнер воркспейсов, в реестр идёт только `packages/core`. Лицензия — MIT (`LICENSE`).

Сборка: `npm ci`, затем `npm run build` / `npm test`. Node >= 24.
