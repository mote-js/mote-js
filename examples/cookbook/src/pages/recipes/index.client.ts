/**
 * Список и поиск (9).
 *
 * Форма стоит `method="get"`, поэтому без скрипта она уходит на сервер как обычная строка запроса, а со
 * скриптом тот же переход делает `navigate`: адрес меняется, данные приходят с сервера по `?mote=data`,
 * документ не перезагружается (8.5). `?q=` читает loader — шаблон не разбирает адрес.
 *
 * Определение компонента отдаётся объектом: проверщик шаблона читает ключи default export (3).
 */

import { type Members, navigate } from '@mote-js/core';

import { fieldText, type ListData, SITE, share } from '../../site.js';

/** Строка запроса формы: пустые поля в адрес не попадают. */
function queryOf(fields: FormData): string {
  const params = new URLSearchParams();
  const tag = fieldText(fields, 'tag').trim();
  const term = fieldText(fields, 'q').trim();
  if (tag !== '') {
    params.set('tag', tag);
  }
  if (term !== '') {
    params.set('q', term);
  }
  const text = params.toString();
  return text === '' ? '' : `?${text}`;
}

async function search(event: Event): Promise<void> {
  event.preventDefault();
  const at = `/recipes${queryOf(new FormData(event.target as HTMLFormElement))}`;
  // `false` — адрес не в таблице или данных нет: пусть документ грузит браузер, у него этот путь есть (8.5).
  if (!(await navigate(at))) {
    window.location.assign(at);
  }
}

export default {
  head(props: Members) {
    const data = props.data as ListData | null;
    const at = data?.absolute ?? '/recipes';
    const alone = data && (data.tag !== '' || data.term !== '') ? ` — поиск ${data.term || `#${data.tag}`}` : '';
    const title = `${SITE.name}: рецепты${alone}`;
    const description = `${SITE.description} ${data?.found ?? 0} подходит под фильтр.`;
    return { description, meta: share(at, title, description, 'website'), title };
  },
  props: { data: null as ListData | null },
  search,
};
