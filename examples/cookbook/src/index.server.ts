/**
 * Сервер пилота (6, 8, 9).
 *
 * Один `handle` на `Request`, `serve` — сокет под ним. Дев-сервер собирает такой же handler сам из тех же
 * опций, поэтому разница между «на столе» и «в проде» — только в манифесте и в том, кто пишет `<head>`.
 *
 * Файл становится точкой сборки серверного бандля (`src/index.server.ts`, 8): всё, что он импортирует, уходит в
 * `dist/server`, и база вместе с ним — в клиентский граф это не попадает, потому что таблица `mote:routes`
 * называет серверные модули только здесь (5, 6).
 */

import { routes } from 'mote:routes/server';
import { fileURLToPath } from 'node:url';
import { createHandler, serve } from '@mote-js/core/server';
import { buildStyles, readManifest } from '@mote-js/core/vite';

import { loadEnv } from './config.js';
import { errorPage, notFoundPage } from './errors.js';
import { SITE_HEAD } from './site.js';

import type { ServerHandle } from '@mote-js/core/server';

// Клиентский бандль лежит рядом с этим файлом: путь от модуля, а не от `cwd` (8).
const client = fileURLToPath(new URL('../client/', import.meta.url));

const manifest = readManifest(client, { entry: 'src/index.ts' });

const handle = createHandler({
  entry: manifest.entry ?? undefined,
  head: SITE_HEAD,
  lang: 'ru',
  notFound: notFoundPage,
  // Стек наружу не выходит: боевой ответ показывает ту же страницу, что и браузер без dev-сервера (6).
  onError: (error, context) => errorPage(error, context),
  routes,
  styles: buildStyles(manifest),
});

/**
 * Тот же слушатель, что отдаёт проект: `port` 0 берёт свободный, что нужно харнессу (8).
 *
 * `assets` — папка клиентского бандля: документ рисует handler, а чанки и листы дописываются с диска, иначе
 * гидрация не получает своего модуля и страница остаётся статичной (8). Порядок именно такой: несуществующий
 * файл уходит handler'у, поэтому его `notFound` отвечает и на url, и на опечатку в имени чанка.
 */
function listen(port = 3000): Promise<ServerHandle> {
  return serve({ assets: client, handler: handle, port });
}

loadEnv();

export { handle, listen };
