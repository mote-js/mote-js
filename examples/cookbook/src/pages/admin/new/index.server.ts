/**
 * Запись нового рецепта (6, 8.5).
 *
 * Loader видит метод запроса и на POST-е пишет в базу, а потом редиректит на страницу правки: адрес созданной
 * записи становится известен только здесь, и решать его странице было бы нечестно.
 */

import { defineLoader, redirect } from '@mote-js/core/server';

import { absoluteUrl } from '../../../config.js';
import { bySlug, put } from '../../../recipes.js';
import { draftOf, type EditorData, formOf } from '../../../site.js';

const load = defineLoader<EditorData>(async ({ method, request }) => {
  const absolute = absoluteUrl('/admin/new');
  const empty = { absolute, draft: formOf(null), mode: 'new', note: '', problem: '' } as const;
  if (method !== 'POST') {
    return empty;
  }

  const fields = await request.formData();
  const parsed = draftOf(fields);
  if (!parsed.draft) {
    return { ...empty, draft: parsed.form, problem: parsed.problem };
  }
  if (bySlug(parsed.draft.slug)) {
    return { ...empty, draft: parsed.form, problem: `Рецепт ${parsed.draft.slug} уже есть — задайте другой адрес.` };
  }
  put(parsed.draft);
  throw redirect(`/admin/recipes/${parsed.draft.slug}`);
});

export { load };
