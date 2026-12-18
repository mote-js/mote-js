/**
 * Данных здесь нет — есть адрес (9).
 *
 * `canonical` и `og:url` обязаны быть абсолютными, а абсолютный адрес знает только сервер: у шаблона в руках
 * `props.url` без начала. Loader даёт странице ровно это одну строку, базу не читает.
 */

import { defineLoader } from '@mote-js/core/server';

import { absoluteUrl } from '../../config.js';

import type { PageData } from '../../site.js';

const load = defineLoader<PageData>(() => ({
  absolute: absoluteUrl('/about'),
  heading: 'Как устроен этот пилот',
}));

export { load };
