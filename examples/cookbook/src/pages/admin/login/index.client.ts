/** Вход: та же форма с JS и без него — loader читает метод запроса (8.5). */

import { send } from '../../../forms.js';

import type { LoginData } from '../../../site.js';

async function save(event: Event): Promise<void> {
  event.preventDefault();
  await send(event.target as HTMLFormElement);
}

export default {
  head: { title: 'Вход — админка' },
  props: { data: null as LoginData | null },
  save,
};
