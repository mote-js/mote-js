/**
 * Чужой адрес в админке — это 404 страницы проекта, а не пустая форма: иначе правка несуществующей записи
 * выглядела бы как создание (6, 9).
 *
 * POST остаётся на этом же адресе: loader читает метод, пишет строку и отдаёт те же данные, из которых
 * страница только что была нарисована, — поэтому `mutate` перечитывает форму без перехода (8.5).
 */

import { defineLoader } from '@mote-js/core/server';

import { absoluteUrl } from '../../../../config.js';
import { notFoundPage } from '../../../../errors.js';
import { bySlug, put } from '../../../../recipes.js';
import { draftOf, type EditorData, formOf } from '../../../../site.js';

const load = defineLoader<EditorData>(async ({ method, params, request, url }) => {
  const slug = params.slug ?? '';
  const recipe = bySlug(slug);
  if (!recipe) {
    return notFoundPage({ url });
  }
  const base = { absolute: absoluteUrl(url), draft: formOf(recipe), mode: 'edit', note: '', problem: '' } as const;
  if (method !== 'POST') {
    return base;
  }

  const parsed = draftOf(await request.formData(), slug);
  if (!parsed.draft) {
    return { ...base, draft: parsed.form, problem: parsed.problem };
  }
  put(parsed.draft);
  return { ...base, draft: formOf(parsed.draft), note: 'Сохранено.' };
});

export { load };
