/**
 * Данные списка: `q` и `tag` берутся из строки запроса (6, 9).
 *
 * Для страницы это обычный loader — она не знает, пришёл запрос как переход браузера или как ответ на
 * `?mote=data`. Именно поэтому поиск работает и без JS: форма отдаёт те же поля на тот же адрес.
 */

import { defineLoader } from '@mote-js/core/server';

import { absoluteUrl } from '../../config.js';
import { find, tags } from '../../recipes.js';

import type { ListData } from '../../site.js';

const load = defineLoader<ListData>(({ query }) => {
  const found = find({ tag: query.get('tag') ?? '', term: query.get('q') ?? '' });
  const at = new URLSearchParams();
  if (found.tag !== '') {
    at.set('tag', found.tag);
  }
  if (found.term !== '') {
    at.set('q', found.term);
  }
  return {
    ...found,
    // `canonical` фильтра — сам фильтр: два одинаковых вопроса не должны спорить за одно место в выдаче.
    absolute: absoluteUrl(`/recipes${at.toString() === '' ? '' : `?${at}`}`),
    tags: tags(),
  };
});

export { load };
