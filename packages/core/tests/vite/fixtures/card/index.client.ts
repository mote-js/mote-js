// Компонент с объявленными пропсами: имя атрибута на теге проверяется по ним (2.2, 2.9).
import { signal } from '../../../../src/index.js';

export type CardProps = {
  isPrimary?: boolean;
  title: string;
};

export default {
  props: { isPrimary: false, title: '' } satisfies CardProps,
  state: () => ({
    opened: signal(false),
  }),
  toggle() {
    // Заглушка: шаблон читает имя метода, а тела фикстуры плагин не касается — важен сам контракт модуля.
  },
};
