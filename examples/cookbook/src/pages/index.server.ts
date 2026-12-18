/**
 * Данные главной (6, 9).
 *
 * Три запроса к базе и один на адрес: страница не знает ни drizzle, ни `process.env`, ни как выглядит
 * абсолютная ссылка. Именно поэтому `absolute` считается здесь, а не в шаблоне — `index.client.ts` живёт в
 * браузере, где `node:path` нет (5).
 */

import { defineLoader } from '@mote-js/core/server';

import { absoluteUrl } from '../config.js';
import { recent, tags, total } from '../recipes.js';

import type { HomeData } from '../site.js';

const load = defineLoader<HomeData>(() => ({
  absolute: absoluteUrl('/'),
  heading: 'рецепты на каждый день',
  latest: recent(4),
  lead: 'Пять записей лежат в sqlite, главная читает их на сервере, а админка пишет обратно тем же адресом.',
  tags: tags(),
  total: total(),
}));

export { load };
