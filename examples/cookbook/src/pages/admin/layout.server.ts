/**
 * Сессия админки: middleware папки и её данные (6, 9).
 *
 * Middleware висит на обёртке, поэтому закрывает и список, и формы, и будущие страницы папки — автор не
 * забывает поставить проверку на новый файл. Исключение одно: вход, иначе закрытая страница не смогла бы
 * сама себя открыть.
 *
 * Оба экспорта читаются из одного файла: таблица страниц называет серверный модуль папки целиком (5).
 */

import { defineLoader, defineMiddleware, redirect } from '@mote-js/core/server';

import { currentCook } from '../../auth.js';

import type { LayoutData } from '../../site.js';

/** Имя повара для шапки: loader обёртки бежит после её же middleware, поэтому кука здесь заведомо есть. */
const load = defineLoader<LayoutData>(({ cookies }) => ({ cook: currentCook(cookies)?.name ?? '' }));

const middleware = defineMiddleware((ctx, next) => {
  if (ctx.path.startsWith('/admin/login')) {
    return next();
  }
  if (!currentCook(ctx.cookies)) {
    throw redirect('/admin/login');
  }
  return next();
});

export { load, middleware };
