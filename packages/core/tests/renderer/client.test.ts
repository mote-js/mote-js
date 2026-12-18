// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';

import { defineComponent, mount, renderStateScript, renderToString } from '../../src/renderer/index.js';
import { signal } from '../../src/signals/index.js';

type Writes = {
  attrs: string[];
  removed: string[];
  texts: number;
};

/** Разметка без гидрационных якорей: сравнивать смысл, а не сервисные метки. */
const canon = (html: string) =>
  html
    .replaceAll(/<!--(?:mt|\/?mb) [^>]*-->/g, '')
    .replaceAll(/<!--[^>]*-->/g, '')
    .replaceAll(/ data-m-h="[^"]*"/g, '')
    .replaceAll('=""', '')
    .replaceAll(/\s+/g, ' ')
    .trim();

const click = (el: Element): void => {
  el.dispatchEvent(new document.defaultView!.Event('click'));
};

/**
 * Клиентский интерпретатор того же плана (4). Он пристыковывается к узлам сервера, а не пересобирает их,
 * поэтому каждая проверка держит две части: «узел остался тот же» и «значение всё-таки изменилось».
 */
const firstText = (el: Element): null | Text => {
  for (let node = el.firstChild; node; node = node.nextSibling) {
    if (node.nodeType === 3) {
      return node as Text;
    }
  }
  return null;
};

const input = (el: Element): void => {
  el.dispatchEvent(new document.defaultView!.Event('input'));
};

const tags = (el: Element) => [...el.children].map((n) => n.tagName.toLowerCase());

const textNodes = (el: Element): Text[] =>
  [el, ...el.querySelectorAll('*')].flatMap((n) => [...n.childNodes]).filter((n): n is Text => n.nodeType === 3);

const texts = (el: Element) =>
  [...el.childNodes]
    .filter((n) => n.nodeType === 3)
    .map((n) => (n as Text).data)
    .join('');

/** Аксессор `data` живёт не на `Text.prototype`, а выше по цепочке — её и обходим. */
function dataAccessor(
  node: Node,
): null | { read: (target: Node) => string; write: (target: Node, value: string) => void } {
  for (
    let proto = Object.getPrototypeOf(node) as null | object;
    proto;
    proto = Object.getPrototypeOf(proto) as null | object
  ) {
    const desc = Object.getOwnPropertyDescriptor(proto, 'data');
    if (desc?.get && desc.set) {
      // Возвращаем замыкания, а не сами аксессоры: `this` им даёт узел из вызова, а не носитель пары.
      return {
        read: (target) => (desc.get as () => string).call(target),
        write(target, value) {
          (desc.set as (value: string) => void).call(target, value);
        },
      };
    }
  }
  return null;
}

/** Серверная разметка уходит в div так, как её получил бы браузер. */
function page(html: string, tail = ''): Element {
  const host = document.createElement('div');
  host.innerHTML = html + tail;
  document.body.appendChild(host);
  return host;
}

/**
 * Счётчик записей в узел: «мутации касаются только затронутых узлов» им проверяется точнее, чем
 * сравнением разметки. Сеттеры пробрасывают вызов оригиналу — считается только реальная запись.
 */
function spy(el: Element): Writes {
  const box: Writes = { attrs: [], removed: [], texts: 0 };
  const write = el.setAttribute.bind(el);
  el.setAttribute = (name: string, value: string) => {
    box.attrs.push(name);
    write(name, value);
  };
  const drop = el.removeAttribute.bind(el);
  el.removeAttribute = (name: string) => {
    box.removed.push(name);
    drop(name);
  };
  for (const node of textNodes(el)) {
    const access = dataAccessor(node);
    if (!access) {
      continue;
    }
    Object.defineProperty(node, 'data', {
      configurable: true,
      get: () => access.read(node),
      set(next: string) {
        if (next !== access.read(node)) {
          box.texts += 1;
        }
        access.write(node, next);
      },
    });
  }
  return box;
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('пристыковка оставляет узлы на месте', () => {
  const c = defineComponent({
    state: () => ({ cls: 'lead', n: 1, title: 'Альфа', user: { name: 'Ян' } }),
    template: '<h1>{title}</h1><p class="{cls}" data-n="{n}">Привет, {user.name}!</p><footer>статичный</footer>',
  });

  it('attach не создаёт ни одного элемента и не меняет текстовые узлы', () => {
    const { html, snapshot } = renderToString(c);
    const host = page(html);
    const before = [...host.querySelectorAll('*')];
    const h1 = host.querySelector('h1')!;
    const p = host.querySelector('p')!;
    const titleNode = firstText(h1);
    const greetNode = [...p.childNodes].filter((n) => n.nodeType === 3)[1];

    mount(host, c, undefined, { state: snapshot });
    expect([...host.querySelectorAll('*')].every((n, i) => n === before[i])).toBe(true);
    expect(firstText(h1)).toBe(titleNode);
    expect([...p.childNodes].filter((n) => n.nodeType === 3)[1]).toBe(greetNode);
    expect(texts(h1)).toBe('Альфа');
    expect(texts(p)).toBe('Привет, Ян!');
  });

  it('update мутирует только затронутые узлы', () => {
    const host = page(renderToString(c).html);
    const h1 = host.querySelector('h1')!;
    const p = host.querySelector('p')!;
    const footer = host.querySelector('footer')!;
    const titleNode = firstText(h1);
    const footerSpy = spy(footer);
    const pSpy = spy(p);
    const inst = mount(host, c);

    inst.scope.title = 'Бета';
    expect(texts(h1)).toBe('Бета');
    expect(firstText(h1)).toBe(titleNode);
    expect(pSpy.texts).toBe(0);
    expect(pSpy.attrs).toEqual([]);
    expect(footerSpy.texts).toBe(0);
    expect(footerSpy.attrs).toEqual([]);
    expect(footerSpy.removed).toEqual([]);

    inst.scope.cls = 'big';
    expect(pSpy.attrs).toEqual(['class']);
    expect(p.getAttribute('class')).toBe('big');
    expect(p.getAttribute('data-n')).toBe('1');

    inst.scope.user = { name: 'Ия' };
    expect(texts(p)).toBe('Привет, Ия!');
  });

  it('dispose останавливает привязки', () => {
    const host = page(renderToString(c).html);
    const h1 = host.querySelector('h1')!;
    const inst = mount(host, c);
    inst.dispose();
    inst.scope.title = 'после dispose';
    expect(texts(h1)).toBe('Альфа');
  });
});

describe('атрибуты, которые сервер уже вписал в разметку', () => {
  it('смешанное значение переписывается целиком', () => {
    const c = defineComponent({
      state: () => ({ avatar: 'a.png', name: 'Ян', user: { id: 7 } }),
      template: '<a href="/users/{user.id}" title="{name}"><img src="{avatar}"></a>',
    });
    const host = page(renderToString(c).html);
    expect(canon(host.innerHTML)).toBe('<a href="/users/7" title="Ян"><img src="a.png"></a>');
    const a = host.querySelector('a')!;
    const inst = mount(host, c);
    inst.scope.user = { id: 8 };
    inst.scope.name = 'Лёля';
    expect(a.getAttribute('href')).toBe('/users/8');
    expect(a.getAttribute('title')).toBe('Лёля');
    expect(host.querySelector('img')!.getAttribute('src')).toBe('a.png');
  });

  it('булев атрибут появляется и исчезает', () => {
    const c = defineComponent({
      state: () => ({ on: '' }),
      template: '<button type="button" disabled="{on}">A</button>',
    });
    const host = page(renderToString(c).html);
    const btn = host.querySelector('button')!;
    const inst = mount(host, c);
    expect(btn.hasAttribute('disabled')).toBe(false);
    inst.scope.on = 1;
    expect(btn.hasAttribute('disabled')).toBe(true);
    inst.scope.on = '';
    expect(btn.hasAttribute('disabled')).toBe(false);
  });

  it('регистр имени атрибута сохранён при записи', () => {
    const c = defineComponent({
      state: () => ({ v: '0 0 1 1' }),
      template: '<svg viewBox="{v}"><use href="#a"/></svg>',
    });
    const host = page(renderToString(c).html);
    const svg = host.querySelector('svg')!;
    const inst = mount(host, c);
    inst.scope.v = '0 0 2 2';
    expect(svg.getAttribute('viewBox')).toBe('0 0 2 2');
    expect(svg.outerHTML).toContain('viewBox="0 0 2 2"');
  });

  it('пустой class не рисуется, а собранный из частей пишется', () => {
    const c = defineComponent({ state: () => ({ a: '', b: '  ' }), template: '<div class="{a} {b}">x</div>' });
    const host = page(renderToString(c).html);
    const div = host.querySelector('div')!;
    const inst = mount(host, c);
    expect(div.hasAttribute('class')).toBe(false);
    inst.scope.a = 'раз';
    expect(div.getAttribute('class')).toBe('раз');
    inst.scope.a = '';
    expect(div.hasAttribute('class')).toBe(false);
  });

  it('m-bind с сигналом в значении и приоритетом явного атрибута', () => {
    const c = defineComponent({
      state: () => ({ custom: 'me@x', fields: { hidden: signal(false), placeholder: 'Email' } }),
      template: '<input value="{custom}" m-bind="fields">',
    });
    const host = page(renderToString(c).html);
    const field = host.querySelector('input')!;
    const inst = mount(host, c);
    expect(field.getAttribute('value')).toBe('me@x');
    expect(field.getAttribute('placeholder')).toBe('Email');
    inst.scope.fields = { hidden: true, placeholder: 'Пароль' };
    expect(field.getAttribute('placeholder')).toBe('Пароль');
    expect(field.hasAttribute('hidden')).toBe(true);
  });
});

describe('события привязывает только клиент', () => {
  it('обработчик по имени, выражение и нативная inline-строка', () => {
    const seen: string[] = [];
    const c = defineComponent({
      state: () => ({ count: 0, handleSubmit: () => seen.push('submit') }),
      template:
        '<button type="submit" onclick="handleSubmit">Ok</button><button type="button" onclick="{count++}">+1</button><button type="button" onclick="count++">нативный</button><p>{count}</p>',
    });
    const host = page(renderToString(c).html);
    const [byName, byExpr, native] = [...host.querySelectorAll('button')];
    mount(host, c);
    expect(byName!.hasAttribute('onclick')).toBe(false);
    click(byName!);
    click(byExpr!);
    click(byExpr!);
    expect(seen).toEqual(['submit']);
    expect(texts(host.querySelector('p')!)).toBe('2');
    expect(native!.getAttribute('onclick')).toBe('count++');
  });

  it('двусторонние value и textarea пишут в обе стороны', () => {
    const c = defineComponent({
      state: () => ({ body: 'текст', email: 'a@b' }),
      template: '<input value="{email}"><textarea>{body}</textarea>',
    });
    const host = page(renderToString(c).html);
    const inst = mount(host, c);
    const field = host.querySelector('input') as HTMLInputElement;
    const area = host.querySelector('textarea') as HTMLTextAreaElement;
    field.value = 'new@x';
    input(field);
    expect(inst.scope.email).toBe('new@x');
    inst.scope.email = 'third@x';
    expect(field.value).toBe('third@x');
    inst.scope.body = 'новое';
    expect(area.value).toBe('новое');
    area.value = 'введено';
    input(area);
    expect(inst.scope.body).toBe('введено');
  });

  it('равное значение не переписывается: курсор остаётся', () => {
    const c = defineComponent({ state: () => ({ a: 1, email: 'a@b' }), template: '<input value="{email}"><p>{a}</p>' });
    const host = page(renderToString(c).html);
    const p = host.querySelector('p')!;
    const inst = mount(host, c);
    const writes = spy(p);
    inst.scope.a = 1;
    expect(writes.texts).toBe(0);
    inst.scope.a = 2;
    expect(writes.texts).toBe(1);
  });
});

describe('поток управления на живых узлах', () => {
  it('цепочка m-if перестраивает регион, маркеры остаются', () => {
    const c = defineComponent({
      state: () => ({ err: true, n: 1, shown: false }),
      template: '<div m-if="shown">Показ {n}</div><div m-else-if="err">Ошибка</div><div m-else>Пусто</div>',
    });
    const host = page(renderToString(c).html);
    const only = () => host.querySelectorAll('div');
    expect(canon(host.innerHTML)).toBe('<div>Ошибка</div>');
    const inst = mount(host, c);
    const markers = [...host.childNodes].filter((n) => n.nodeType === 8).length;
    expect(only().length).toBe(1);

    inst.scope.shown = true;
    expect(canon(host.innerHTML)).toBe('<div>Показ 1</div>');
    inst.scope.err = true;
    expect(texts(host.querySelector('div')!)).toBe('Показ 1');
    inst.scope.shown = false;
    inst.scope.err = false;
    expect(canon(host.innerHTML)).toBe('<div>Пусто</div>');
    inst.scope.err = false;
    expect(only().length).toBe(1);
    expect([...host.childNodes].filter((n) => n.nodeType === 8).length).toBe(markers);
  });

  it('m-key на ветке заменяет узел, а не переписывает его', () => {
    const c = defineComponent({
      state: () => ({ mode: 'edit' }),
      template: '<p m-if="mode === \'edit\'" m-key="\'edit\'">{mode}</p><p m-else>view</p>',
    });
    const host = page(renderToString(c).html);
    const inst = mount(host, c);
    const editNode = host.querySelector('p')!;
    inst.scope.mode = 'view';
    expect(host.querySelector('p')).not.toBe(editNode);
    expect(texts(host.querySelector('p')!)).toBe('view');
    inst.scope.mode = 'edit';
    expect(texts(host.querySelector('p')!)).toBe('edit');
  });

  it('список сверяется по m-key: перестановка, добавление, удаление', () => {
    const c = defineComponent({
      state: () => ({
        items: [
          { id: 'a', n: 1 },
          { id: 'b', n: 2 },
          { id: 'c', n: 3 },
        ],
      }),
      template: '<ul><li m-for="item of items" m-key="item.id"><b>{item.n}</b></li></ul>',
    });
    const host = page(renderToString(c).html);
    const before = [...host.querySelectorAll('li')];
    const bolds = before.map((li) => li.querySelector('b')!);
    const inst = mount(host, c);
    expect([...host.querySelectorAll('li')].every((li, i) => li === before[i])).toBe(true);
    expect(tags(host.querySelector('ul')!)).toEqual(['li', 'li', 'li']);

    inst.scope.items = [
      { id: 'c', n: 3 },
      { id: 'a', n: 1 },
      { id: 'b', n: 2 },
    ];
    const after = [...host.querySelectorAll('li')];
    // A kept node is recognised by the element it was, so the expectation reads as the order it claims.
    const labels = new Map([
      [before[0], 'a'],
      [before[1], 'b'],
      [before[2], 'c'],
    ]);
    expect(after.map((li) => labels.get(li) ?? 'new')).toEqual(['c', 'a', 'b']);
    expect(after.map((li) => li.querySelector('b'))).toEqual([bolds[2], bolds[0], bolds[1]]);

    inst.scope.items = [
      { id: 'c', n: 30 },
      { id: 'd', n: 4 },
    ];
    const third = [...host.querySelectorAll('li')];
    expect(third.length).toBe(2);
    expect(third[0]).toBe(after[0]);
    expect(third[1]).not.toBe(after[1]);
    expect(texts(third[0]!.querySelector('b')!)).toBe('30');

    inst.scope.items = [];
    expect(host.querySelectorAll('li').length).toBe(0);
    inst.scope.items = [{ id: 'z', n: 9 }];
    expect(texts(host.querySelector('li')!.querySelector('b')!)).toBe('9');
  });

  it('индекс из цикла пересчитывается, m-if внутри списка фильтрует', () => {
    const counter = defineComponent({
      state: () => ({
        items: [
          { id: 'a', name: 'А' },
          { id: 'b', name: 'Б' },
        ],
      }),
      template: '<ul><li m-for="(item, index) of items" m-key="item.id">{index + 1}. {item.name}</li></ul>',
    });
    const host = page(renderToString(counter).html);
    const inst = mount(host, counter);
    expect([...host.querySelectorAll('li')].map((li) => li.textContent)).toEqual(['1. А', '2. Б']);
    inst.scope.items = [
      { id: 'b', name: 'Б' },
      { id: 'a', name: 'А' },
    ];
    expect([...host.querySelectorAll('li')].map((li) => li.textContent)).toEqual(['1. Б', '2. А']);

    const filtered = defineComponent({
      state: () => ({
        items: [
          { n: 1, ok: true },
          { n: 2, ok: false },
        ],
      }),
      template: '<ul><li m-for="item of items" m-key="item.n" m-if="item.ok">{item.n}</li></ul>',
    });
    const box = page(renderToString(filtered).html);
    const list = mount(box, filtered);
    expect(canon(box.innerHTML)).toBe('<ul><li>1</li></ul>');
    list.scope.items = [
      { n: 1, ok: true },
      { n: 2, ok: true },
    ];
    expect(canon(box.innerHTML)).toBe('<ul><li>1</li><li>2</li></ul>');
  });
});

describe('вложенные компоненты на клиенте', () => {
  it('оба экземпляра пристыкованы к своим узлам, проп течёт', () => {
    const inner = defineComponent({
      computed: { extra: (s: { [key: string]: unknown }) => String(s['mirrored']).toUpperCase() },
      name: 'my-inner',
      props: { label: 'нет' },
      state: (props) => ({ mirrored: signal(props.label) }),
      template: '<p>{label} / {extra}</p>',
    });
    const page1 = defineComponent({
      components: { 'my-inner': inner },
      state: () => ({ word: 'раз' }),
      template: '<my-inner label="{word}"></my-inner><my-inner></my-inner>',
    });
    const { html, snapshot } = renderToString(page1);
    const host = page(html, renderStateScript(snapshot));
    const paras = [...host.querySelectorAll('p')];
    const nodes = paras.map((p) => firstText(p));
    const inst = mount(host, page1);
    expect(paras.map(texts)).toEqual(['раз / РАЗ', 'нет / НЕТ']);
    inst.scope.word = 'два';
    // state(props) снимает значение при создании экземпляра: живым остаётся имя пропа, а не его зеркало.
    expect(texts(paras[0]!)).toBe('два / РАЗ');
    expect(texts(paras[1]!)).toBe('нет / НЕТ');
    expect(host.querySelectorAll('p').length).toBe(2);
    expect(paras.map((p) => firstText(p))).toEqual(nodes);
  });

  it('class мержится на attach и переживает update', () => {
    const button = defineComponent({
      name: 'my-button',
      props: { label: 'Ok' },
      template: '<button type="button" class="button">{label}</button>',
    });
    const wrap = defineComponent({
      components: { 'my-button': button },
      state: () => ({ tone: 'primary' }),
      template: '<my-button class="{tone}"></my-button>',
    });
    const host = page(renderToString(wrap).html);
    const btn = host.querySelector('button')!;
    expect(btn.getAttribute('class')).toBe('button primary');
    const inst = mount(host, wrap);
    inst.scope.tone = 'ghost';
    expect(btn.getAttribute('class')).toBe('button ghost');
    inst.scope.tone = 'button';
    expect(btn.getAttribute('class')).toBe('button');
    inst.scope.tone = '';
    expect(btn.getAttribute('class')).toBe('button');
  });

  it('обёртка is пристыкована, проп доходит до ребёнка', () => {
    const list = defineComponent({ name: 'my-list', props: { rows: 0 }, template: '<li>{rows}</li><li>второй</li>' });
    const wrap = defineComponent({
      components: { 'my-list': list },
      state: () => ({ n: 3 }),
      template: '<my-list class="card" is="ul" rows="{n}"></my-list>',
    });
    const host = page(renderToString(wrap).html);
    const ul = host.querySelector('ul')!;
    const inst = mount(host, wrap);
    expect(ul.getAttribute('class')).toBe('card');
    expect(texts(ul.querySelectorAll('li')[0]!)).toBe('3');
    inst.scope.n = 9;
    expect(texts(ul.querySelectorAll('li')[0]!)).toBe('9');
    expect(host.querySelectorAll('ul').length).toBe(1);
  });

  it('слоты пристыкованы и читают область родителя', () => {
    const card = defineComponent({
      name: 'my-card',
      template: '<section><h3><slot name="header">типовой</slot></h3><slot>Тело</slot></section>',
    });
    const wrap = defineComponent({
      components: { 'my-card': card },
      state: () => ({ head: 'Заголовок', msg: 'Контент' }),
      template: '<my-card><p>{msg}</p><template m-slot="header"><b>{head}</b></template></my-card>',
    });
    const host = page(renderToString(wrap).html);
    expect(canon(host.innerHTML)).toBe('<section><h3><b>Заголовок</b></h3><p>Контент</p></section>');
    const inst = mount(host, wrap);
    inst.scope.msg = 'Другое';
    inst.scope.head = 'Иное';
    expect(texts(host.querySelector('p')!)).toBe('Другое');
    expect(texts(host.querySelector('b')!)).toBe('Иное');

    const fallbackCard = defineComponent({ name: 'my-card', template: '<section><slot>Тело</slot></section>' });
    const blankPage = defineComponent({
      components: { 'my-card': fallbackCard },
      template: '<my-card><!-- только комментарий --></my-card>',
    });
    const blank = page(renderToString(blankPage).html);
    mount(blank, blankPage);
    expect(texts(blank.querySelector('section')!)).toBe('Тело');
  });
});

describe('состояние восстанавливается без рассинхронизации', () => {
  it('корень берёт прочитанные поля из элемента __state__', () => {
    const c = defineComponent({
      computed: { greet: (_s: { [key: string]: unknown }, props: { name: string }) => `Привет, ${props.name}` },
      props: { name: 'гость' },
      template: '<p>{greet}</p>',
    });
    const { html, snapshot } = renderToString(c, { name: 'Ян' });
    const host = page(html, renderStateScript(snapshot));
    const p = host.querySelector('p')!;
    const inst = mount(host, c);
    expect(inst.scope.name).toBe('Ян');
    expect(texts(p)).toBe('Привет, Ян');
    inst.scope.name = 'Лёля';
    expect(texts(p)).toBe('Привет, Лёля');
  });

  it('значение из snapshot перекрывает state()', () => {
    const c = defineComponent({ state: () => ({ a: signal(1), b: 2 }), template: '<p>{a}-{b}</p>' });
    const host = page(
      renderToString(c).html,
      renderStateScript([
        { id: 'a', value: 42 },
        { id: 'b', value: 2 },
      ]),
    );
    const inst = mount(host, c);
    expect(inst.scope.a).toBe(42);
    expect(texts(host.querySelector('p')!)).toBe('42-2');
  });

  it('state: false игнорирует элемент страницы', () => {
    const c = defineComponent({ state: () => ({ a: 1, b: 2 }), template: '<p>{a}</p><span>{b}</span>' });
    const { html } = renderToString(c);
    const host = page(
      html,
      renderStateScript([
        { id: 'a', value: 42 },
        { id: 'b', value: 9 },
      ]),
    );
    const inst = mount(host, c, undefined, { state: false });
    expect(inst.scope.a).toBe(1);
    expect(texts(host.querySelector('p')!)).toBe('1');
  });
});

describe('ошибки и выбор режима', () => {
  const c = defineComponent({ state: () => ({ a: 1 }), template: '<p>{a}</p>' });

  it('нет цели — E_MOUNT_TARGET', () => {
    expect(() => mount(null, c)).toThrow(/E_MOUNT_TARGET/);
    expect(() => mount(undefined, c)).toThrow(/E_MOUNT_TARGET/);
  });

  it('разметка без якорей — E_HYDRATION_MISMATCH', () => {
    const host = page(renderToString(c, undefined, { hydrate: false }).html);
    expect(() => mount(host, c)).toThrow(/E_HYDRATION_MISMATCH/);
  });

  it('явный hydrate при пустой цели — та же ошибка, а не тихое создание', () => {
    const host = page('');
    expect(() => mount(host, c, undefined, { hydrate: true, state: false })).toThrow(/E_HYDRATION_MISMATCH/);
  });

  it('пустая цель рендерится созданием и принимает shadow root', () => {
    const host = page('');
    mount(host, c, { a: 5 }, { state: false });
    expect(canon(host.innerHTML)).toBe('<p>1</p>');

    const shadowHost = page('');
    const root = shadowHost.attachShadow({ mode: 'open' });
    root.innerHTML = renderToString(c).html;
    mount(root, c);
    expect(texts(root.querySelector('p')!)).toBe('1');
  });
});

describe('клиентский рендер совпадает с серверным', () => {
  const card = defineComponent({
    name: 'my-card',
    template: '<section class="card"><h3><slot name="header">типовой</slot></h3><slot>Тело</slot></section>',
  });
  const page2 = defineComponent({
    components: { 'my-card': card },
    state: () => ({
      body: 'текст',
      box: 'wrap',
      email: 'a@b',
      items: [
        { id: 'a', n: 1 },
        { id: 'b', n: 2 },
      ],
      shown: false,
      title: 'Заголовок',
      x: 2,
    }),
    template:
      '<div class="{box}" data-x="{x}"><h2>{title}!</h2>' +
      '<p m-if="shown">Показ</p><p m-else>Скрыто</p>' +
      '<ul><li m-for="item of items" m-key="item.id">{item.n}</li></ul>' +
      '<my-card class="outer"><b>{title}</b><template m-slot="header"><i>Шапка</i></template></my-card>' +
      '<input value="{email}"><textarea>{body}</textarea><br></div>',
  });

  it('созданный клиентом документ равен разметке сервера', () => {
    const server = canon(renderToString(page2).html);
    const host = page('');
    mount(host, page2, undefined, { state: false });
    expect(canon(host.innerHTML)).toBe(server);
  });

  it('и этот документ живёт так же', () => {
    const host = page('');
    const inst = mount(host, page2, undefined, { state: false });
    inst.scope.title = 'Новый';
    expect(texts(host.querySelector('h2')!)).toBe('Новый!');
    expect(texts(host.querySelector('b')!)).toBe('Новый');
    inst.scope.shown = true;
    expect(canon(host.innerHTML)).toContain('<p>Показ</p>');
    inst.scope.items = [
      { id: 'b', n: 22 },
      { id: 'a', n: 1 },
    ];
    expect([...host.querySelectorAll('li')].map((li) => li.textContent)).toEqual(['22', '1']);
  });
});
