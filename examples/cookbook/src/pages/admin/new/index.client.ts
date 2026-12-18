/** Создание рецепта: форма та же, что и в правке, но адрес ещё никто не выбирал (9). */

import { send } from '../../../forms.js';
import { DIFFICULTIES, DIFFICULTY, type EditorData } from '../../../site.js';

async function save(event: Event): Promise<void> {
  event.preventDefault();
  await send(event.target as HTMLFormElement);
}

export default {
  constants: { DIFFICULTIES, DIFFICULTY },
  head: { title: 'Новый рецепт — админка' },
  props: { data: null as EditorData | null },
  save,
};
