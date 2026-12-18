import { describe, expect, it } from 'vitest';

import {
  decodeSnapshot,
  defineComponent,
  encodeSnapshot,
  renderStateScript,
  renderToString,
  STATE_ELEMENT_ID,
} from '../../src/renderer/index.js';
import { signal } from '../../src/signals/index.js';

/**
 * Snapshot — это то, чем клиент обязан согласиться с байтами сервера (4), поэтому проверяется и отбор
 * полей, и перенос значений, которые JSON не выразить, и отказ на том, что перенести нельзя.
 */
const render = (component: Parameters<typeof renderToString>[0]) => renderToString(component).snapshot;

describe('отбор полей', () => {
  it('в snapshot попадает только прочитанное рендером', () => {
    const c = defineComponent({
      state: () => ({ a: 1, b: 2, later: signal('не прочитан') }),
      template: '<p>{a}</p>',
    });
    expect(render(c)).toEqual([{ id: 'a', value: 1 }]);
  });

  it('signal и plain-поле переносятся одинаково', () => {
    const c = defineComponent({ state: () => ({ a: signal(1), b: 2 }), template: '<p>{a}-{b}</p>' });
    expect(render(c).map((entry) => entry.value)).toEqual([1, 2]);
  });

  it('id экземпляра отличает двух детей одного компонента', () => {
    const inner = defineComponent({ name: 'my-inner', state: () => ({ a: 'внутри' }), template: '<p>{a}</p>' });
    const page = defineComponent({
      components: { 'my-inner': inner },
      state: () => ({ rows: [1, 2] }),
      template: '<div m-for="row of rows" m-key="row"><my-inner></my-inner></div>',
    });
    const ids = render(page).map((entry) => entry.id);
    expect(ids.filter((id) => id.endsWith('|a'))).toEqual(['s0#1.2|a', 's0#2.2|a']);
    expect(ids).toContain('rows');
  });

  it('проп корня, прочитанный state(), тоже в snapshot', () => {
    const c = defineComponent({
      props: { title: 'нет' },
      state: (props) => ({ shown: props.title.toUpperCase() }),
      template: '<p>{shown}</p>',
    });
    const { snapshot } = renderToString(c, { title: 'Да' });
    expect(snapshot).toContainEqual({ id: 'shown', value: 'ДА' });
    expect(snapshot).toContainEqual({ id: 'title', value: 'Да' });
  });
});

describe('перенос значений', () => {
  it('значения, которые JSON не выразить, возвращаются своими', () => {
    const c = defineComponent({
      state: () => ({
        a: { big: 7n, d: new Date(0), map: new Map([['k', 1]]), n: NaN, neg: -0, re: /x/gi, set: new Set([1, 2]) },
      }),
      template: '<p>{a}</p>',
    });
    const back = decodeSnapshot(encodeSnapshot(render(c)))[0]!.value as Record<string, unknown>;
    expect((back.d as Date).getTime()).toBe(0);
    expect(back.n).toBeNaN();
    expect(Object.is(back.neg, -0)).toBe(true);
    expect(back.big).toBe(7n);
    expect((back.re as RegExp).source).toBe('x');
    expect((back.set as Set<number>).size).toBe(2);
    expect((back.map as Map<string, number>).get('k')).toBe(1);
  });

  it('undefined не путается с отсутствием поля', () => {
    const c = defineComponent({ state: () => ({ a: undefined }), template: '<p>{a}</p>' });
    const back = decodeSnapshot(encodeSnapshot(render(c)));
    expect(back).toHaveLength(1);
    expect(back[0]!.id).toBe('a');
    expect(back[0]!.value).toBeUndefined();
  });

  it('функция в значении — отказ, а не тихая потеря', () => {
    const c = defineComponent({ state: () => ({ fn: () => 1 }), template: '<p>{fn}</p>' });
    expect(() => encodeSnapshot(render(c))).toThrow(/E_SNAPSHOT_UNSUPPORTED/);
  });

  it('ссылка на себя в значении — отказ', () => {
    const loop: Record<string, unknown> = {};
    loop['self'] = loop;
    const c = defineComponent({ state: () => ({ o: loop }), template: '<p>{o}</p>' });
    expect(() => encodeSnapshot(render(c))).toThrow(/E_SNAPSHOT_UNSUPPORTED/);
  });

  it('открывающая скобка не закрывает элемент раньше времени', () => {
    const c = defineComponent({ state: () => ({ a: '</script><b>x' }), template: '<p>{a}</p>' });
    const json = encodeSnapshot(render(c));
    expect(json).not.toContain('</script>');
    expect(decodeSnapshot(json)[0]!.value).toBe('</script><b>x');
  });
});

describe('элемент страницы', () => {
  it('встраивается как application/json с известным id', () => {
    const c = defineComponent({ state: () => ({ a: 1 }), template: '<p>{a}</p>' });
    const script = renderStateScript(renderToString(c).snapshot);
    expect(script.startsWith(`<script type="application/json" id="${STATE_ELEMENT_ID}">`)).toBe(true);
    expect(script.endsWith('</script>')).toBe(true);
  });

  it('чужая форма данных читается как ошибка, а не как undefined', () => {
    expect(() => decodeSnapshot('{"a":1}')).toThrow(/E_SNAPSHOT_UNSUPPORTED/);
    expect(() => decodeSnapshot('[{"value":1}]')).toThrow(/E_SNAPSHOT_UNSUPPORTED/);
  });
});
