import { describe, expect, it } from 'vitest';

import { signal } from '../../signals/index.js';
import { defineComponent, renderToString } from '../index.js';

import type { ComponentDefinition, Members } from '../index.js';

/**
 * Серверный интерпретатор (4): разметка сверяется с примерами раздела 2, а якоря гидрации — с тем, что
 * потом читает `mount`. Маркеры здесь помеха, поэтому большая часть проверок идёт через `bare`.
 */
const strip = (html: string) => html.replaceAll(/<!--(?:mt|\/?mb) [^>]*-->/g, '').replaceAll(/ data-m-h="[^"]*"/g, '');

const bare = (html: string) => strip(html).replaceAll(/\s+/g, ' ').trim();
const marks = (html: string) => (html.match(/<!--(?:mt|mb|\/mb) [^>]*-->/g) ?? []).join(' ');

const out = (definition: ComponentDefinition, props?: Members, options?: Parameters<typeof renderToString>[2]) =>
  bare(renderToString(definition, props, options).html);

describe('2.1 текст', () => {
  it('значения и смешанные части', () => {
    expect(
      out({
        state: () => ({ n: 1, title: 'Заголовок', user: { name: 'Ян' } }),
        template: '<h1>{title}</h1><p>Привет, {user.name}! {n + 1}</p>',
      }),
    ).toBe('<h1>Заголовок</h1><p>Привет, Ян! 2</p>');
  });

  it('у каждого выражения свой маркер', () => {
    const { html } = renderToString({ state: () => ({ a: 1, b: 2 }), template: '<p>{a}{b}</p>' });
    // site 0 отдан элементу, поэтому части текста идут под s1 и s2.
    expect(marks(html)).toBe('<!--mt s1--> <!--mt s2-->');
  });

  it('экранированные скобки — текст', () => {
    expect(out({ state: () => ({ x: 1 }), template: '<p>\\{буквально\\} {x}</p>' })).toBe('<p>{буквально} 1</p>');
  });

  it('содержимое script и style читается как есть', () => {
    const { html } = renderToString({
      state: () => ({ x: 1 }),
      template: '<script>var a = {x: 1};</script><style>p{color:red}</style>',
    });
    expect(html).toContain('<script>var a = {x: 1};</script>');
    expect(html).toContain('<style>p{color:red}</style>');
  });

  it('текст экранируется', () => {
    expect(out({ state: () => ({ raw: '<b>&"x"' }), template: '<p>{raw}</p>' })).toBe('<p>&lt;b&gt;&amp;"x"</p>');
  });
});

describe('2.2 атрибуты', () => {
  it('смешанное значение собирается из частей', () => {
    expect(
      out({
        state: () => ({ name: 'Ян', user: { id: 7 } }),
        template: '<a href="/users/{user.id}" title="{name}">Профиль</a>',
      }),
    ).toBe('<a href="/users/7" title="Ян">Профиль</a>');
  });

  it('литералы и голый булев атрибут остаются как написаны', () => {
    expect(
      out({
        state: () => ({}),
        template: '<input type="text" name="email"><button type="submit" disabled>Send</button>',
      }),
    ).toBe('<input type="text" name="email"><button type="submit" disabled>Send</button>');
  });

  it('truthy рисует булев атрибут, falsy убирает', () => {
    expect(
      out({ state: () => ({ on: signal(1) }), template: '<button type="button" disabled="{on}">A</button>' }),
    ).toMatch(/^<button type="button" disabled>A<\/button>/);
    expect(out({ state: () => ({ on: '' }), template: '<button type="button" disabled="{on}">A</button>' })).toBe(
      '<button type="button">A</button>',
    );
  });

  it('0 и false у небулевого имени — значение', () => {
    expect(out({ state: () => ({}), template: '<input min="{0}" max="{false}">' })).toBe('<input min="0" max="false">');
  });

  it('булев атрибут из таблиц компилятора рисуется присутствием', () => {
    // `nomodule` не было в `BOOLEAN_ATTRIBUTES`, и truthy рисовал `nomodule="1"` там, где достаточно
    // голого имени: присутствие булева атрибута и есть значение (2.2).
    expect(out({ state: () => ({ legacy: 1 }), template: '<script nomodule="{legacy}">var a = 1;</script>' })).toBe(
      '<script nomodule>var a = 1;</script>',
    );
    expect(out({ state: () => ({ legacy: '' }), template: '<script nomodule="{legacy}">var a = 1;</script>' })).toBe(
      '<script>var a = 1;</script>',
    );
  });

  it('пустое и whitespace значение не рисуется', () => {
    expect(out({ state: () => ({ a: '', b: '  ' }), template: '<div class="{a} {b}">x</div>' })).toBe('<div>x</div>');
    expect(out({ state: () => ({ u: null }), template: '<a href="{u}">x</a>' })).toBe('<a>x</a>');
  });

  it('регистр имени атрибута сохраняется', () => {
    expect(out({ state: () => ({ v: '0 0 1 1' }), template: '<svg viewBox="{v}"><use href="#a"/></svg>' })).toBe(
      '<svg viewBox="0 0 1 1"><use href="#a"></use></svg>',
    );
  });

  it('void-теги не закрываются', () => {
    expect(out({ state: () => ({ u: 'a.png' }), template: '<img src="{u}"><br><br />' })).toBe(
      '<img src="a.png"><br><br>',
    );
  });
});

describe('2.3 и 2.4 двусторонние привязки', () => {
  it('одинарное имя помечается для клиента, значение стоит в разметке', () => {
    const { html } = renderToString({
      state: () => ({ body: 'текст', email: 'a@b', ok: true }),
      template: '<input value="{email}" checked="{ok}"><input value="{email + \'@\'}"><textarea>{body}</textarea>',
    });
    expect(html).toContain('data-m-h=');
    expect(strip(html)).toContain('<input value="a@b" checked>');
    expect(strip(html)).toContain('<textarea>текст</textarea>');
  });

  it('внутри textarea маркеров нет: парсер прочитал бы их как текст', () => {
    const { html } = renderToString({ state: () => ({ body: 'текст' }), template: '<textarea>{body}</textarea>' });
    expect(marks(html)).toBe('');
    expect(html).toContain('data-m-h');
  });
});

describe('2.5 m-bind', () => {
  it('явный атрибут перекрывает ключ объекта', () => {
    expect(
      out({
        state: () => ({ custom: 'me@x', fields: { onclick: 'go', placeholder: 'Email', value: 'no' } }),
        template: '<input value="{custom}" m-bind="fields">',
      }),
    ).toBe('<input value="me@x" onclick="go" placeholder="Email">');
  });

  it('inline-объект даёт атрибуты, а функция не попадает в разметку', () => {
    const { html } = renderToString({
      state: () => ({ handleClick: () => 'ok' }),
      template: '<div m-bind="{ class: \'card\', onclick: handleClick }">x</div>',
    });
    expect(strip(html)).toContain('class="card"');
    expect(html).not.toContain('function');
  });
});

describe('2.6 события', () => {
  it('обработчик имени и выражение в разметку не пишутся, нативная строка остаётся', () => {
    const { html } = renderToString({
      state: () => ({ count: 0, handleSubmit: () => undefined }),
      template:
        '<button type="submit" onclick="handleSubmit">Ok</button><button type="button" onclick="{count++}">+1</button><button type="button" onclick="count++">+1</button>',
    });
    expect(html).not.toContain('onclick="handleSubmit"');
    expect(html).not.toContain('onclick="{count++}"');
    expect(html).toContain('onclick="count++"');
  });
});

describe('2.7 поток управления', () => {
  it('цепочка выбирает одну ветку, пара маркеров остаётся', () => {
    const { html } = renderToString({
      state: () => ({ status: 'ready' }),
      template:
        '<div m-if="status === \'loading\'">Загрузка</div><div m-else-if="status === \'error\'">Ошибка</div><div m-else>Готово</div>',
    });
    expect(bare(html)).toMatch(/<div>Готово<\/div>$/);
    expect(marks(html)).toBe('<!--mb s0--> <!--/mb s0-->');
  });

  it('ложная ветка оставляет маркеры', () => {
    expect(renderToString({ state: () => ({}), template: '<div m-if="0">да</div>' }).html).toBe(
      '<!--mb s0--><!--/mb s0-->',
    );
  });

  it('список и его пункты заякорены по m-key', () => {
    const { html } = renderToString({
      state: () => ({
        items: [
          { id: 'b', name: 'Вторая' },
          { id: 'a', name: 'Первая' },
        ],
      }),
      template: '<li m-for="(item, index) of items" m-key="item.id">{index + 1}. {item.name}</li>',
    });
    expect(bare(html)).toBe('<li>1. Вторая</li><li>2. Первая</li>');
    expect(html).toContain('<!--mb s0#b-->');
    expect(html).toContain('<!--mb s0#a-->');
  });

  it('m-if на пункте списка работает фильтром и не съедает якорь', () => {
    const { html } = renderToString({
      state: () => ({
        items: [
          { n: 1, ok: true },
          { n: 2, ok: false },
        ],
      }),
      template: '<ul><li m-for="item of items" m-key="item.n" m-if="item.ok">{item.n}</li></ul>',
    });
    expect(strip(html)).toContain('<li>1</li>');
    expect(bare(html)).not.toContain('2');
    expect(html.match(/<!--mb s\d+#\d+-->/g) ?? []).toHaveLength(2);
  });

  it('повторный m-key в одном списке — ошибка', () => {
    expect(() =>
      renderToString({
        state: () => ({ items: [{ id: 1 }, { id: 1 }] }),
        template: '<li m-for="item of items" m-key="item.id">{item}</li>',
      }),
    ).toThrow(/E_INVALID_DIRECTIVE/);
  });
});

describe('2.8 — 2.10 вложенные компоненты', () => {
  const button = defineComponent({
    name: 'my-button',
    props: { label: 'Ok' },
    state: () => ({ busy: false, tries: 0 }),
    template: '<button type="button" class="button" disabled="{busy}" onclick="{tries++}">{label}</button>',
  });

  it('class мержится: внутренние слова раньше, дубликаты через Set', () => {
    expect(
      out({
        components: { 'my-button': button },
        state: () => ({}),
        template: '<my-button class="primary" data-id="7" aria-label="Save"></my-button>',
      }),
    ).toBe('<button type="button" class="button primary" data-id="7" aria-label="Save">Ok</button>');
    const chip = defineComponent({
      name: 'my-chip',
      state: () => ({ text: 'x' }),
      template: '<span class="chip">{text}</span>',
    });
    expect(
      out({ components: { 'my-chip': chip }, state: () => ({}), template: '<my-chip class="a chip"></my-chip>' }),
    ).toBe('<span class="chip a">x</span>');
  });

  it('обёртка для компонента без единого корня, проп на теге не уходит в атрибут', () => {
    const list = defineComponent({
      name: 'my-list',
      props: { rows: 0 },
      state: () => ({}),
      template: '<li>первый</li><li>второй</li>',
    });
    const { html } = renderToString({
      components: { 'my-list': list },
      state: () => ({ n: 3, seen: 0 }),
      template: '<my-list class="card" is="ul" rows="{n}" onclick="{seen++}"></my-list>',
    });
    expect(bare(html)).toBe('<ul class="card"><li>первый</li><li>второй</li></ul>');
    expect(html).not.toContain('rows');
    expect(html).toContain('data-m-h');
  });

  it('слоты: именованный, типовой и отсутствующий', () => {
    const card = defineComponent({
      name: 'my-card',
      state: () => ({}),
      template: '<section><h3><slot name="header">типовой</slot></h3><slot>Тело</slot></section>',
    });
    expect(
      out({
        components: { 'my-card': card },
        state: () => ({}),
        template: '<my-card><p>Контент</p><template m-slot="header"><b>Заголовок</b></template></my-card>',
      }),
    ).toBe('<section><h3><b>Заголовок</b></h3><p>Контент</p></section>');
    expect(
      out({
        components: { 'my-card': card },
        state: () => ({}),
        template: '<my-card>   <!-- только комментарий --></my-card>',
      }),
    ).toBe('<section><h3>типовой</h3>Тело</section>');
  });

  it('проп по умолчанию и computed ребёнка', () => {
    const inner = defineComponent({
      computed: { extra: () => 'вычислимое' },
      name: 'my-inner',
      props: { title: 'нет' },
      state: (props) => ({ mirrored: signal(props.title) }),
      template: '<p>{title} / {extra}</p>',
    });
    expect(out({ components: { 'my-inner': inner }, state: () => ({}), template: '<my-inner></my-inner>' })).toBe(
      '<p>нет / вычислимое</p>',
    );
  });

  it('ключ m-bind на компоненте — проп, а не атрибут', () => {
    const inner = defineComponent({
      name: 'my-inner',
      props: { items: [] as number[] },
      state: () => ({}),
      template: '<p>{items.length}</p>',
    });
    expect(
      out({
        components: { 'my-inner': inner },
        state: () => ({ list: [1, 2, 3] }),
        template: '<my-inner m-bind="{ items: list }"></my-inner>',
      }),
    ).toBe('<p>3</p>');
  });
});

describe('2.11 и 2.12', () => {
  it('комментарий живёт в dev и исчезает в prod', () => {
    const definition: ComponentDefinition = { state: () => ({ x: 1 }), template: '<!-- подсказка --><p>{x}</p>' };
    expect(renderToString(definition).html).toMatch(/^<!-- подсказка -->/);
    expect(renderToString(definition, undefined, { comments: false }).html).not.toContain('подсказка');
  });

  it('незарегистрированный дефисный тег — обычный custom element (1.8)', () => {
    // Рендер не выбирает за браузер: тег остаётся тегом, и рисует его сам браузер.
    expect(renderToString({ state: () => ({}), template: '<no-such-tag class="x">привет</no-such-tag>' }).html).toMatch(
      /^<no-such-tag [^>]*class="x"[^>]*>привет<\/no-such-tag>$/,
    );
  });

  it('шаблон обязателен', () => {
    expect(() => renderToString({ state: () => ({}) })).toThrow(/E_TEMPLATE_MISSING/);
  });
});
