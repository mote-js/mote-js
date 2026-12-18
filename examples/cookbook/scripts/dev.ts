// Дев-сервер пилота: vite с нашим плагином и тот же handler, что отвечает в проде (8, 9).
// Запуск: npm run dev -w examples/cookbook
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { createDevServer } from '@mote-js/core/vite';

import { loadEnv, siteRoot } from '../src/config.ts';
import { errorPage, notFoundPage } from '../src/errors.ts';
import { SITE_HEAD } from '../src/site.ts';

const dev = await createDevServer({
  head: SITE_HEAD,
  lang: 'ru',
  notFound: notFoundPage,
  // На столе стек принадлежит странице: именно за этим dev-сервер и запускается (8).
  onError: (error, context) => errorPage(error, context, true),
  root: siteRoot(),
});

const url = await dev.listen();

// Корень — папка рядом со скриптом, а не `process.cwd()`: харнесс запускается из корня репозитория, и база,
// переехавшая между этими двумя, ищет неприятностей на свою голову (9).
process.env.COOKBOOK_ROOT ??= fileURLToPath(new URL('../', import.meta.url));

loadEnv();
// Абсолютные адреса строятся от того же начала, которое открыл браузер, — иначе `canonical` ссылается в никуда.
process.env.COOKBOOK_ORIGIN ??= url;
console.info(`cookbook: ${url}`);
