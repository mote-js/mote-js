/**
 * Логика карточки рецепта (7.1, 9).
 *
 * Пропы скалярные, а не одним объектом: так `difficulty` остаётся `Difficulty`, `minutes` — числом, и шаблон
 * обращается к ним без `?.` и без приведения типов (2.2). `level` — не данные, а способ посадки блока в чужую
 * иерархию заголовков: `2` под `h1` списка, `3` под `h2` секции главной. Проверщик читает ключи default export,
 * поэтому определение отдаётся объектом, а не через `defineComponent` (3).
 *
 * Текст берётся из `site.js` — те же `DIFFICULTY` и `minutesText`, что печатают список и страница рецепта (9).
 */

import { DIFFICULTY, minutesText } from '../../site.js';

import type { Difficulty } from '../../db/schema.ts';

export default {
  constants: { DIFFICULTY },
  helpers: { minutesText },
  props: {
    description: '',
    difficulty: 'normal' as Difficulty,
    level: 3,
    minutes: 0,
    slug: '',
    title: '',
  },
};
