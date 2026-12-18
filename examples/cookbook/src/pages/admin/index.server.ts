/**
 * Список и его правки (6, 8.5).
 *
 * Одна страница принимает три POST-а: выход, удаление и ничего. Разбор идёт по полям формы, а не по разным
 * адресам, — поэтому форма без скрипта делает ровно то же самое, что и `mutate` со скриптом (8.5).
 */

import { defineLoader, redirect } from '@mote-js/core/server';

import { signOut } from '../../auth.js';
import { absoluteUrl } from '../../config.js';
import { every, remove } from '../../recipes.js';
import { fieldText } from '../../site.js';

import type { AdminData } from '../../site.js';

const load = defineLoader<AdminData>(async ({ cookies, method, request }) => {
  const absolute = absoluteUrl('/admin');
  if (method === 'POST') {
    const fields = await request.formData();
    if (fields.get('_logout')) {
      signOut(cookies);
      throw redirect('/admin/login');
    }
    const doomed = fieldText(fields, '_delete').trim();
    if (doomed !== '') {
      remove(doomed);
      return { absolute, note: `Рецепт ${doomed} удалён.`, rows: every() };
    }
  }
  return { absolute, note: '', rows: every() };
});

export { load };
