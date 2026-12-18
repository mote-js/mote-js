// Область видимости шаблона рядом (index.html): константы, хелперы, состояние, computed, пропсы.
// Формы те же, что в контракте компонента (3), но без `defineComponent` — тип-проверка смотрит на
// default export как на него (шаг 4 добавит обёртку, типы останутся совместимы).
import { computed, signal } from '../../../../src/index.js';

type Author = {
  name: string;
};

export type RecipeProps = {
  slug: string;
  title: string;
};

type Step = {
  id: string;
  text: string;
};

export default {
  computed: {
    // И функция-производная: шаблон читает её результат.
    label: () => 'steps',
    // Computed как есть: шаблон читает значение, а не коробку.
    total: computed(() => 3),
  },
  constants: {
    MAX_STEPS: 10,
  },
  helpers: {
    formatStep: (index: number, text: string): string => `${index + 1}. ${text}`,
  },
  save(): void {
    // Заглушка: фикстура нужна компилятору как объявление метода, её тело здесь не выполняется.
  },
  // Первый параметр фабрики состояния — пропсы компонента; отсюда тип-проверка знает `title` и `slug`.
  state: (props: RecipeProps) => ({
    author: signal<Author | null>(null),
    done: signal(false),
    slug: props.slug,
    steps: signal<Step[]>([]),
    title: props.title,
    tone: signal('plain'),
  }),
};
