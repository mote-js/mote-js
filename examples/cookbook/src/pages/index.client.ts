/**
 * Главная страница (9).
 *
 * Данные приходят с сервера, поэтому шаблон ничего не читает сам: `data?.latest` — тот список, который
 * назвал loader. `head` здесь же: сервер рисует его в `<head>` документа, а клиент обновляет при переходе
 * (5, 8.5), поэтому одна и та же страница одинаково выглядит и для браузера, и для поисковика.
 *
 * Модуль отдаёт определение компонента объектом, а не через `defineComponent`: проверщик шаблона читает
 * ключи default export, и обёртка спрятала бы `props` за полями `Component` (3).
 */

import { type HomeData, SITE, share } from '../site.js';

import type { Members } from '@mote-js/core';

export default {
  head(props: Members) {
    const data = props.data as HomeData | null;
    const at = data?.absolute ?? '/';
    const title = `${SITE.name} — ${data?.heading ?? 'рецепты'}`;
    const description = data?.lead ?? SITE.description;
    // `og:title` называет страницу, а не сайт: именно эту строку показывает превью в мессенджере.
    return { description, meta: share(at, title, description, 'website'), title };
  },
  // `data` объявлен prop-ом, а не взят из воздуха: имя должно быть видно проверщику шаблона (2.2, 6).
  props: { data: null as HomeData | null },
};
