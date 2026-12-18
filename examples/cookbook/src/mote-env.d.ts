/**
 * Виртуальные модули сборки (5, 8).
 *
 * `mote:routes` и `mote:routes/server` существуют только пока проект собирает плагин: их называет
 * `generateRoutesModule`, а на столе их отдаёт vite-плагин. Ни редактор, ни `tsc` их не видят, поэтому
 * точка входа без этого файла не проходит проверку типов — проект объявляет форму таблицы сам, а её
 * описывает пакет.
 *
 * Файл нарочно без top-level `import`: объявление модуля в файле-модуле стало бы дополнением несуществующего
 * модуля, а не ambient-объявлением. Импорт типа живёт внутри тела — там он остаётся частью объявления.
 */
declare module 'mote:routes' {
  import type { RouteRecord } from '@mote-js/core';

  const routes: readonly RouteRecord[];
  export default routes;
  export { routes };
}

declare module 'mote:routes/server' {
  import type { RouteRecord } from '@mote-js/core';

  /** Та же таблица, но с названными `index.server.ts`: её читает только сервер (6). */
  const routes: readonly RouteRecord[];
  export default routes;
  export { routes };
}
