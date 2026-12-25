import { describe, expect, it } from 'vitest';

import {
  collectExpressions,
  eventAttributes,
  isTwoWayBinding,
  KNOWN_DIRECTIVES,
  parseForValue,
  parseTemplate,
} from '../parse.js';

import type { ParseOptions, TemplateAttribute, TemplateElement } from '../parse.js';

const parse = (source: string, options: ParseOptions = {}) => parseTemplate(source, { file: 'test.html', ...options });

const codes = (source: string, options: ParseOptions = {}) => parse(source, options).diagnostics.map((d) => d.code);

/**
 * Корень разобранного шаблона. Отсутствующий узел роняет тест: иначе `?.` в проверке превращает
 * непройденный разбор в зелёный результат.
 */
const rootOf = (source: string): TemplateElement => {
  const element = parse(source).elements[0];
  if (!element) {
    throw new Error(`элемент не разобран: ${source}`);
  }
  return element;
};

/** Атрибут по имени, с гарантией присутствия — тот же смысл, что у `rootOf` для узла. */
const attrOf = (source: string, name: string): TemplateAttribute => {
  const found = rootOf(source).attributes.find((item) => item.lowerName === name);
  if (!found) {
    throw new Error(`атрибут ${name} не разобран: ${source}`);
  }
  return found;
};

/** Текст выражения так, как он стоит в исходнике: смещения должны возвращать записанное. */
const written = (source: string, start: number, end: number) => source.slice(start, end);

describe('структура шаблона', () => {
  it('принимает обе формы void-тега, каноном оставая без косой черты', () => {
    const result = parse('<div><br><br /></div>');
    expect(result.diagnostics).toEqual([]);
    expect(result.elements[0]?.children).toHaveLength(2);
  });

  it('бросает ошибку на самозакрытый контейнер', () => {
    expect(codes('<my-comp />')).toContain('E_SELF_CLOSING_CONTAINER');
  });

  it('требует явного закрывающего тега', () => {
    expect(codes('<div><span></div>')).toContain('E_UNCLOSED_ELEMENT');
    expect(codes('<div>text')).toContain('E_UNCLOSED_ELEMENT');
  });

  it('не придумывает закрывающий тег там, где его нет', () => {
    expect(codes('</div>')).toContain('E_STRAY_END_TAG');
    // void-элемент не содержит текста, и `</br>` — ошибка, а не восстановление.
    expect(codes('<br></br>')).toContain('E_STRAY_END_TAG');
  });

  it('несовпадение тегов называет обоими именами', () => {
    const result = parse('<div><span>x</div>');
    const mismatch = result.diagnostics.find((d) => d.code === 'E_MISMATCHED_END_TAG');
    expect(mismatch?.detail).toContain('</div>');
    expect(mismatch?.detail).toContain('span');
  });

  it('внутри svg самозакрытие законно, регистр сохраняется', () => {
    const result = parse('<svg viewBox="0 0 1 1"><path d="M0 0"/><circle /></svg>');
    expect(result.diagnostics).toEqual([]);
    const svg = result.elements[0];
    const path = svg?.children.find((n): n is TemplateElement => n.kind === 'element' && n.tag === 'path');
    expect(path?.kind).toBe('element');
    expect(svg?.attributes[0]?.name).toBe('viewBox');
    expect(path?.attributes[0]?.name).toBe('d');
  });

  it('имя компонента — только kebab-case', () => {
    expect(codes('<BlogCard />')).toContain('E_UNKNOWN_TAG');
    expect(codes('<div class="x"></div>')).toEqual([]);
  });

  it('дефисный тег — компонент или custom element, парсер не выбирает', () => {
    // 1.8: имя с дефисом проходит всегда; тем, кто его рисует, занимается реестр, а не проверка разметки.
    expect(codes('<my-card></my-card>')).toEqual([]);
    expect(codes('<blog-card></blog-card>')).toEqual([]);
    expect(codes('<my-video></my-video>')).toEqual([]);
  });

  it('логика в разметку не пишется: скрипт и стиль — только содержимое', () => {
    // 1.1: серверный скрипт живёт в index.server.ts, поэтому маркера `server` не существует.
    expect(codes('<script server>x</script>')).toContain('E_UNKNOWN_ATTRIBUTE');
    expect(codes('<script type="module">const a = { };</script>')).toEqual([]);
    expect(codes('<style>.a { color: red }</style>')).toEqual([]);
  });

  it('смещения узла точны', () => {
    const result = parse('<div><span>hi</span></div>');
    const span = result.elements[0]?.children[0];
    expect(span?.kind).toBe('element');
    expect(written(result.source, span?.start ?? 0, span?.end ?? 0)).toBe('<span>hi</span>');
    const text = span?.kind === 'element' ? span.children[0] : undefined;
    expect(text?.kind).toBe('text');
    if (text?.kind === 'text') {
      expect(written(result.source, text.start, text.end)).toBe('hi');
    }
  });
});

describe('атрибуты', () => {
  it('различает пустое значение и его отсутствие', () => {
    const source = '<input disabled="" a=1 b value="{x}"><input>';
    const disabled = attrOf(source, 'disabled');
    const a = attrOf(source, 'a');
    const bare = attrOf(source, 'b');
    const value = attrOf(source, 'value');
    expect(disabled.hasValue).toBe(true);
    expect(disabled.raw).toBe('');
    expect(a.raw).toBe('1');
    expect(a.quote).toBe('unquoted');
    expect(bare.hasValue).toBe(false);
    expect(value.expression?.text).toBe('x');
    // Конец каждого атрибута — ровно за последним написанным символом.
    expect(written(source, disabled.start, disabled.end)).toBe('disabled=""');
    expect(written(source, a.start, a.end)).toBe('a=1');
    expect(written(source, bare.start, bare.end)).toBe('b');
    expect(written(source, value.start, value.end)).toBe('value="{x}"');
  });

  it('кавычки любого вида и безкавычное значение равноправны', () => {
    expect(codes("<a href='/users/{user.id}'>x</a>")).toEqual([]);
    expect(codes('<a href=/x/{y}>z</a>')).toEqual([]);
    const source = "<a href='/users/{user.id}'>x</a>";
    const attr = parse(source).elements[0]?.attributes[0];
    const expr = attr?.parts.find((p) => p.kind === 'expression');
    expect(expr?.text).toBe('user.id');
    if (expr) {
      expect(written(source, expr.contentStart ?? 0, expr.contentEnd ?? 0)).toBe('user.id');
    }
  });

  it('смешанное значение — не одно выражение', () => {
    const attr = parse('<div class="button {variant}"></div>').elements[0]?.attributes[0];
    expect(attr?.parts.map((p) => p.kind)).toEqual(['literal', 'expression']);
    expect(attr?.expression).toBeNull();
  });

  it('дубликат атрибута и неизвестное имя — ошибки', () => {
    expect(codes('<div a="1" a="2"></div>')).toContain('E_DUPLICATE_ATTRIBUTE');
    expect(codes('<div unknown-thing="1"></div>')).toContain('E_UNKNOWN_ATTRIBUTE');
    // `nomodule` — булев атрибут spec, раньше его не было в таблице компилятора.
    expect(codes('<script nomodule>x</script>')).toEqual([]);
  });

  it('camelCase-имя атрибута в разметке — ошибка компиляции', () => {
    // 2.2: атрибуты разметки — kebab-case; camelCase — это ключи объекта (m-bind), а не атрибуты тега.
    expect(codes('<my-card isPrimary></my-card>')).toContain('E_CAMEL_CASE_ATTRIBUTE');
    expect(codes('<div strokeWidth="1"></div>')).toContain('E_CAMEL_CASE_ATTRIBUTE');
    // kebab-case проходит; внутри svg (foreign context) регистр сохраняется — viewBox законен.
    expect(codes('<my-card is-primary></my-card>')).toEqual([]);
    expect(codes('<svg viewBox="0 0 1 1"></svg>')).toEqual([]);
  });

  it('data-, aria- и on- проходят, события требуют значения', () => {
    expect(codes('<div data-id="1" aria-label="x" onclick="go()" data-x-y></div>')).toEqual([]);
    expect(codes('<div onclick></div>')).toContain('E_EVENT_WITHOUT_VALUE');
  });

  it('имена атрибутов компонента проверяет тип-чекер, не парсер', () => {
    expect(codes('<my-card unknown-thing="1"></my-card>')).toEqual([]);
  });

  it('двусторонняя привязка — путь к сигналу в value', () => {
    const value = parse('<input value="{email}">').elements[0]?.attributes[0];
    expect(value ? isTwoWayBinding(value) : null).toEqual(['email']);
    const sum = parse('<input value="{email + 1}">').elements[0]?.attributes[0];
    expect(sum ? isTwoWayBinding(sum) : null).toBeNull();
    const placeholder = parse('<input placeholder="{email}">').elements[0]?.attributes[0];
    expect(placeholder ? isTwoWayBinding(placeholder) : null).toBeNull();
  });

  it('нативные события собираются списком', () => {
    const el = parse('<div onclick="go" onmouseover="hover" m-if="x"></div>').elements[0];
    expect(el ? eventAttributes(el).map((a) => a.name) : []).toEqual(['onclick', 'onmouseover']);
  });
});

describe('директивы', () => {
  it('цепочка m-if/m-else читается', () => {
    const source = '<div m-if="user">Hi {user.name}</div><div m-else>Login</div>';
    expect(codes(source)).toEqual([]);
    expect(collectExpressions(parse(source).nodes).map((e) => e.role)).toEqual(['m-if', 'text']);
  });

  it('m-else без цепочки и два условия на одном элементе — ошибки', () => {
    expect(codes('<div m-else>no</div>')).toContain('E_INVALID_DIRECTIVE');
    expect(codes('<div m-if="a" m-else>x</div>')).toContain('E_INVALID_DIRECTIVE');
    expect(codes('<div m-if="a"></div><span></span><div m-else-if="b"></div>')).toContain('E_INVALID_DIRECTIVE');
  });

  it('неизвестная директива не проходит, m-else значения не принимает', () => {
    expect(codes('<div m-show="x">y</div>')).toContain('E_UNKNOWN_DIRECTIVE');
    expect(codes('<div m-else="x">y</div>')).toContain('E_INVALID_DIRECTIVE');
    expect(KNOWN_DIRECTIVES).toContain('m-else-if');
  });

  it('значение директивы не интерполируется: скобки принадлежат выражению', () => {
    const source = '<div m-bind="{ class: \'card\', onclick: handleClick }"></div>';
    const result = parse(source);
    expect(result.diagnostics).toEqual([]);
    const bind = result.elements[0]?.directives.bind;
    expect(bind?.parts.every((p) => p.kind === 'literal')).toBe(true);
    expect(collectExpressions(result.nodes).map((e) => [e.role, e.expr.text])).toEqual([
      ['m-bind', "{ class: 'card', onclick: handleClick }"],
    ]);
  });

  it('m-for читает имена и источник', () => {
    const source = '<li m-for="(item, index) of items" m-key="index">{index}. {item.name}</li>';
    const li = parse(source).elements[0];
    expect(li?.directives.for?.item.name).toBe('item');
    expect(li?.directives.for?.index?.name).toBe('index');
    expect(collectExpressions(parse(source).nodes).map((e) => e.role)).toEqual([
      'm-for-source',
      'm-key',
      'text',
      'text',
    ]);
  });

  it('m-for требует of, вложенный of не мешает', () => {
    expect(codes('<li m-for="item in items">x</li>')).toContain('E_INVALID_DIRECTIVE');
    const source = '<ul><li m-for="x of ys.filter(v => \'a of b\' === v)" m-key="x"></li></ul>';
    const result = parse(source);
    expect(result.diagnostics).toEqual([]);
    const li = result.elements[0]?.children[0];
    expect(li?.kind === 'element' ? li.directives.for?.source.text : null).toBe("ys.filter(v => 'a of b' === v)");
  });

  it('parseForValue даёт смещения, кратные исходнику', () => {
    const source = '<li m-for="(step, i) of steps" m-key="step"></li>';
    const attr = parse(source).elements[0]?.directives.for?.attribute;
    const parsed = attr ? parseForValue(attr) : null;
    expect(parsed?.item.name).toBe('step');
    if (parsed && attr) {
      expect(written(source, parsed.item.start, parsed.item.end)).toBe('step');
      expect(written(source, parsed.index?.start ?? 0, parsed.index?.end ?? 0)).toBe('i');
      expect(written(source, parsed.source.start, parsed.source.end)).toBe('steps');
    }
  });

  it('m-key — выражение, как остальные директивы', () => {
    const source = '<li m-for="item of items" m-key="item.id">{item.name}</li>';
    const key = collectExpressions(parse(source).nodes).find((e) => e.role === 'm-key');
    expect(key?.expr.text).toBe('item.id');
    if (key) {
      expect(written(source, key.expr.contentStart ?? 0, key.expr.contentEnd ?? 0)).toBe('item.id');
    }
    // Статический ключ — строковый литерал, а не поиск имени в области видимости.
    const branch = '<div m-if="mode === \'edit\'" m-key="\'edit\'">x</div>';
    const branchKey = collectExpressions(parse(branch).nodes).find((e) => e.role === 'm-key');
    expect(branchKey?.expr.text).toBe("'edit'");
  });

  it('m-for без m-key не собирается', () => {
    expect(codes('<li m-for="item of items">{item.name}</li>')).toContain('E_LOOP_WITHOUT_KEY');
    // m-key на том же теге закрывает правило, даже рядом с m-if: пункт всё тот же.
    expect(codes('<li m-for="item of items" m-key="item.id">{item.name}</li>')).toEqual([]);
    expect(codes('<li m-for="item of items" m-if="item.ok" m-key="item.id">{item.name}</li>')).toEqual([]);
    // Вложенный цикл отвечает за себя сам.
    expect(codes('<li m-for="row of rows" m-key="row.id"><b m-for="cell of row.cells">{cell}</b></li>')).toEqual([
      'E_LOOP_WITHOUT_KEY',
    ]);
  });

  it('<button> обязан назвать свой тип', () => {
    expect(codes('<button onclick="save">Ok</button>')).toContain('E_BUTTON_WITHOUT_TYPE');
    expect(codes('<button type="submit" onclick="save">Ok</button>')).toEqual([]);
    expect(codes('<button type="button">+1</button><button type="reset">Сброс</button>')).toEqual([]);
    // Тип может прийти через m-bind — на связанном теге проверка молчит.
    expect(codes('<button m-bind="{ type: kind }">Ok</button>')).toEqual([]);
  });

  it('m-slot живёт только на template', () => {
    expect(codes('<my-layout><template m-slot="header">h</template>body</my-layout>')).toEqual([]);
    expect(codes('<div m-slot="header">h</div>')).toContain('E_INVALID_DIRECTIVE');
  });

  it('m-bind читается как объект', () => {
    const el = parse('<input value="{email}" m-bind="formFields">').elements[0];
    expect(el?.directives.bind?.raw).toBe('formFields');
  });
});

describe('интерполяции в дереве', () => {
  it('экранированная скобка остаётся текстом', () => {
    const source = '<p>\\{a\\}</p>';
    const result = parse(source);
    expect(result.diagnostics).toEqual([]);
    expect(collectExpressions(result.nodes)).toHaveLength(0);
    const text = result.elements[0]?.children[0];
    if (text?.kind === 'text') {
      expect(text.parts[0]?.text).toBe('\\{a\\}');
    }
  });

  it('закрывающая скобка без пары — текст', () => {
    const source = '<p>100}</p>';
    expect(codes(source)).toEqual([]);
    expect(collectExpressions(parse(source).nodes)).toHaveLength(0);
  });

  it('текст обрезается, смещения указывают на написанное', () => {
    const source = '<p>{ x } tail</p>';
    const expr = collectExpressions(parse(source).nodes)[0]?.expr;
    expect(expr?.text).toBe('x');
    if (expr) {
      expect(written(source, expr.contentStart ?? 0, expr.contentEnd ?? 0)).toBe('x');
    }
  });

  it('пустое {} — ошибка, а не пустое выражение', () => {
    expect(codes('<p>{}</p>')).toContain('E_INVALID_INTERPOLATION');
  });

  it('незакрытое { не утаскивает за собой файл', () => {
    const source = '<p>{unterminated</p><span>{ok}</span>';
    const result = parse(source);
    expect(result.diagnostics.map((d) => d.code)).toEqual(['E_INVALID_INTERPOLATION']);
    expect(result.diagnostics[0]?.detail).toContain('never closed');
  });

  it('script и style не интерполируются, комментарий — тоже', () => {
    const source = '<script>const a = `${x}`;</script><style>.a{content:"{y}"}</style><p>{z}</p>';
    const result = parse(source);
    expect(result.diagnostics).toEqual([]);
    expect(collectExpressions(result.nodes).map((e) => e.expr.text)).toEqual(['z']);
    const script = result.elements.find((e) => e.tag === 'script');
    expect(script?.children[0]?.kind).toBe('text');
    if (script?.children[0]?.kind === 'text') {
      expect(script.children[0].interpolated).toBe(false);
    }
  });

  it('textarea и title — RCDATA, в них интерполяция есть', () => {
    expect(collectExpressions(parse('<textarea>{postBody}</textarea>').nodes)[0]?.expr.text).toBe('postBody');
    expect(collectExpressions(parse('<title>{t}</title>').nodes).map((e) => e.expr.text)).toEqual(['t']);
  });

  it('комментарии остаются или уходят по опции', () => {
    const source = '<!-- {ignored} --><p>x</p>';
    expect(parse(source).nodes[0]?.kind).toBe('comment');
    expect(codes(source)).toEqual([]);
    expect(parse(source, { keepComments: false }).nodes.every((n) => n.kind !== 'comment')).toBe(true);
  });

  it('полный документ парсится вместе с doctype', () => {
    const source = '<!doctype html><html><head><title>{t}</title></head><body><p>hi</p></body></html>';
    const result = parse(source);
    expect(result.diagnostics).toEqual([]);
    expect(result.nodes[0]?.kind).toBe('declaration');
    // Span декларации захватывает `>`: на отдаваемом документе не появляется дырка.
    const declaration = result.nodes[0];
    if (declaration) {
      expect(written(source, declaration.start, declaration.end)).toBe('<!doctype html>');
    }
    expect(collectExpressions(result.nodes).map((e) => e.expr.text)).toEqual(['t']);
  });
});

/**
 * Критерий готовности шага 3: все примеры раздела 2 парсятся без ошибок.
 * Контейнеры дописаны до закрытой формы — `2.11` требует её явно.
 */
describe('примеры из спецификации', () => {
  const examples: ReadonlyArray<readonly [string, string]> = [
    ['2.1 текст', '<p>Привет, {user.name}! Сегодня {new Date().toLocaleDateString()}.</p>'],
    ['2.1 голая скобка', '<p>Ключ — \\{, значение — \\}</p>'],
    [
      '2.2 литералы',
      '<a href="/about">О нас</a><input type="text" name="email"><button type="submit" disabled>Send</button>',
    ],
    ['2.2 смешанное значение', '<a href="/users/{user.id}">Профиль</a>'],
    [
      '2.2 булев с привязкой',
      '<button type="submit" disabled="{isSaving}">Save</button><input type="checkbox" checked="{agree}">',
    ],
    ['2.2 option', '<option selected="{item.isDefault}">x</option>'],
    ['2.2 ноль остаётся', '<input min="{0}" align="">'],
    ['2.3 односторонняя', '<input value="{format(email)}">'],
    ['2.4 textarea выражением', "<textarea>{postBody + '...'}</textarea>"],
    ['2.5 m-bind именем', '<input m-bind="formFields">'],
    ['2.5 m-bind объектом', '<div m-bind="{ class: \'card\', onclick: handleClick }"></div>'],
    ['2.6 обработчик именем', '<button type="submit" onclick="handleSubmit">Ok</button>'],
    ['2.6 обработчик выражением', '<button type="button" onclick="{index++}">+1</button>'],
    ['2.6 нативная inline', '<button type="button" onclick="index++">+1</button>'],
    [
      '2.7 цепочка',
      '<div m-if="status === \'loading\'">Загрузка</div><div m-else-if="status === \'error\'">Ошибка</div><div m-else>Готово</div>',
    ],
    ['2.7 m-for с индексом', '<li m-for="(item, index) of items" m-key="index">{index + 1}. {item.name}</li>'],
    ['2.7 m-key выражением', '<li m-for="item of items" m-key="item.id"></li>'],
    ['2.7 m-key на ветке', '<div m-if="mode === \'edit\'" m-key="\'edit\'">x</div>'],
    ['2.8 class на компоненте', '<my-button class="primary">Save</my-button>'],
    ['2.9 is литералом', '<my-list class="card" is="span">x</my-list>'],
    ['2.9 is выражением', '<my-list class="card" is="{wrapperTag}">x</my-list>'],
    ['2.9 is через m-bind', '<my-list class="card" m-bind="{ is: \'span\' }">x</my-list>'],
    [
      '2.10 именованные слоты',
      '<my-layout><template m-slot="header">h</template><template m-slot="footer">f</template>Default content</my-layout>',
    ],
    ['2.10 слот из комментария', '<my-card>\n  <!-- TODO: заполнить -->\n</my-card>'],
    ['2.11 чужое пространство имён', '<svg viewBox="0 0 24 24"><path d="M0 0h24v24H0z"/></svg>'],
    ['2.12 комментарии в dev', '<!-- внешний --> <p>{a}</p> <!-- хвост -->'],
  ];

  for (const [name, source] of examples) {
    it(`${name} парсится без ошибок`, () => {
      expect(codes(source)).toEqual([]);
    });
  }
});
