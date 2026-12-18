/**
 * Список админки (9).
 *
 * Удаление — это форма с одним скрытым полем: без скрипта она уходит POST-ом на этот же адрес, со скриптом
 * делает то же самое через `mutate` и перечитывает таблицу из ответа, не перезагружая документ (8.5).
 */

import { send } from '../../forms.js';
import { type AdminData, fieldText, minutesText } from '../../site.js';

import type { Members } from '@mote-js/core';

async function drop(event: Event): Promise<void> {
  event.preventDefault();
  const form = event.target as HTMLFormElement;
  const slug = fieldText(new FormData(form), '_delete');
  if (!window.confirm(`Удалить рецепт ${slug}?`)) {
    return;
  }
  await send(form);
}

export default {
  drop,
  head(props: Members) {
    const data = props.data as AdminData | null;
    return {
      description: `${data?.rows.length ?? 0} записей: правка, создание и удаление.`,
      title: 'Рецепты — админка',
    };
  },
  helpers: { minutesText },
  props: { data: null as AdminData | null },
};
