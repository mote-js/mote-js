/**
 * Страница одного рецепта (9).
 *
 * Кроме обычных `og:`-тегов сюда попадает JSON-LD `Recipe`: поисковик по нему рисует карточку с временем и
 * шагами. Разметку собирает `site.ts` — тот же модуль читает и сервер, и браузер, поэтому карточка одинакова
 * и в статическом экспорте, и после клиентского перехода по `m-link` (8.5).
 *
 * Определение компонента отдаётся объектом: проверщик шаблона читает ключи default export (3).
 */

import { DIFFICULTY, dateText, minutesText, type RecipeData, recipeLd, SITE, share } from '../../../site.js';

import type { Members } from '@mote-js/core';

export default {
  constants: { DIFFICULTY },
  head(props: Members) {
    const data = props.data as null | RecipeData;
    if (!data) {
      return null;
    }
    const { recipe } = data;
    const title = `${recipe.title} — ${minutesText(recipe.minutes)}, ${SITE.name}`;
    return {
      description: recipe.description,
      meta: share(data.absolute, title, recipe.description) + recipeLd(recipe, data.absolute),
      title,
    };
  },
  helpers: { dateText, minutesText },
  props: { data: null as null | RecipeData },
};
