/**
 * Вход пишет куку и уводит на список (6, 9).
 *
 * Редирект идёт из loader-а, а не из страницы: и браузер после POST-а, и `mutate` после `?mote=data` видят
 * одно и то же — ответ, который разворачивается в адрес списка (8.5). Неверный пароль не отвечает ничем,
 * кроме 200: страница показывает подсказку, а не ошибку транспорта.
 */

import { defineLoader, redirect } from '@mote-js/core/server';

import { currentCook, signIn } from '../../../auth.js';
import { absoluteUrl } from '../../../config.js';
import { fieldText } from '../../../site.js';

import type { LoginData } from '../../../site.js';

const load = defineLoader<LoginData>(async ({ cookies, method, request }) => {
  const absolute = absoluteUrl('/admin/login');
  if (currentCook(cookies)) {
    throw redirect('/admin');
  }
  if (method === 'POST') {
    const fields = await request.formData();
    if (signIn(cookies, fieldText(fields, 'password'))) {
      throw redirect('/admin');
    }
    return { absolute, problem: 'Пароль не тот.' };
  }
  return { absolute, problem: '' };
});

export { load };
