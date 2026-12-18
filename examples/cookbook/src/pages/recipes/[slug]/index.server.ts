/**
 * Рецепт и его соседи (6, 8, 9).
 *
 * Чужой адрес не редиректится, а отвечает 404 страницей проекта: ссылка на удалённый рецепт должна остаться
 * ошибкой, а не главной. В режиме данных (8.5) этот ответ уходит клиенту как есть — тот смотрит на `ok` и
 * грузит документ, если страница сказала «нет».
 *
 * `prerender` называет список для статического экспорта: без него маршрут `/:slug` остался бы серверным (8).
 */

import { defineLoader } from '@mote-js/core/server';

import { absoluteUrl } from '../../../config.js';
import { notFoundPage } from '../../../errors.js';
import { bySlug, neighbours, slugs } from '../../../recipes.js';

import type { RecipeData } from '../../../site.js';

const load = defineLoader<RecipeData>(({ params, url }) => {
  const slug = params.slug ?? '';
  const recipe = bySlug(slug);
  if (!recipe) {
    return notFoundPage({ url });
  }
  const { next, prev } = neighbours(slug);
  return { absolute: absoluteUrl(`/recipes/${slug}`), next, prev, recipe };
});

/** Те, что лежат в базе на момент сборки. Новый рецепт появится в статике на следующем прогоне (8). */
function prerender(): string[] {
  return slugs();
}

export { load, prerender };
