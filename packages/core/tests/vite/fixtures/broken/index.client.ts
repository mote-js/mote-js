// Область видимости с намеренно узкими типами: шаблона рядом (index.html) хватает, чтобы проверить
// четыре класса ошибок — отсутствующее имя, отсутствующее свойство, неитерируемый источник `m-for`
// и синтаксис внутри `{}`.
import { signal } from '../../../../src/index.js';

type Step = {
  id: string;
  text: string;
};

export default {
  state: () => ({
    author: signal<null | { name: string }>(null),
    steps: signal<Step[]>([]),
    total: signal(0),
  }),
};
