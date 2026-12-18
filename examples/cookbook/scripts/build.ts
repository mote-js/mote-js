// Сборка пилота: клиент, сервер и — на `--ssg` — статический экспорт (8, 9).
// Запуск: npm run build -w examples/cookbook · npm run build:ssg -w examples/cookbook
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { buildApp } from '@mote-js/core/vite';

import { loadEnv, siteOrigin, siteRoot } from '../src/config.ts';
import { errorPage, notFoundPage } from '../src/errors.ts';
import { SITE_HEAD } from '../src/site.ts';

const isSsg = process.argv.includes('--ssg');

const result = await buildApp({
  root: siteRoot(),
  ...(isSsg
    ? {
        ssg: {
          head: SITE_HEAD,
          // Список страниц экспорт берёт из таблицы и из `prerender` папок; эти опции — про сам документ (8).
          lang: 'ru',
          notFound: notFoundPage,
          onError: (error: unknown, context: { url: string }) => errorPage(error, context),
          origin: siteOrigin(),
        },
      }
    : {}),
});

process.env.COOKBOOK_ROOT ??= fileURLToPath(new URL('../', import.meta.url));
loadEnv();

console.info(`клиент: ${result.clientDir}`);
console.info(`сервер: ${result.serverDir ?? 'не собирался'}`);

if (result.publicDir) {
  console.info(`сайт:   ${result.publicDir} — ${result.urls.length} страниц`);
}
