/**
 * Форма правки (9).
 *
 * Адрес поля `slug` отдаётся на сервер как есть и там не читается: loader берёт `params.slug`, чтобы правка
 * не могла переименовать рецепт и оставить его без страницы.
 */

import { send } from '../../../../forms.js';
import { DIFFICULTIES, DIFFICULTY, type EditorData } from '../../../../site.js';

import type { Members } from '@mote-js/core';

async function save(event: Event): Promise<void> {
  event.preventDefault();
  await send(event.target as HTMLFormElement);
}

export default {
  constants: { DIFFICULTIES, DIFFICULTY },
  head(props: Members) {
    const data = props.data as EditorData | null;
    return {
      description: 'Поля существующего рецепта: сохранение пишет в базу тем же адресом.',
      title: `Правка: ${data?.draft.title ?? 'рецепт'} — админка`,
    };
  },
  props: { data: null as EditorData | null },
  save,
};
