/**
 * Обёртка админки (9).
 *
 * Форма выхода живёт здесь, а пишет на страницу списка: `/admin` — тот адрес, чей loader умеет разбирать
 * `_logout`. После выхода ответ редиректит на вход, и клиент идёт по нему сам — `mutate` читает финальный
 * адрес ответа (8.5). Определение компонента отдаётся объектом: проверщик шаблона читает ключи
 * default export (3).
 */

import { send } from '../../forms.js';
import { type LayoutData, SITE } from '../../site.js';

async function exit(event: Event): Promise<void> {
  event.preventDefault();
  await send(event.target as HTMLFormElement, '/admin');
}

export default {
  exit,
  head: {
    meta: '<meta name="robots" content="noindex,nofollow">',
    // Закрытая часть сайта поисковику не нужна; `<title>` страницы её всё равно перебивает (5).
    title: `Админка — ${SITE.name}`,
  },
  props: { data: null as LayoutData | null },
};
