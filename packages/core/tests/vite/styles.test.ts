// Скоупинг стилей (шаг 7): хэш от папки модуля, постcss-трансформ селекторов и вставка маркера в разметку.
// Здесь проверяется только разбор — что именно эти две функции делают с собранным модулем, видно в
// tests/vite/plugin.test.ts и в tmp/verify-styles.mjs.
import { describe, expect, it } from 'vitest';

import { isMoteError } from '../../src/err-code/index.js';
import { renderToString } from '../../src/renderer/server.js';
import { parseTemplate } from '../../src/template/parse.js';
import {
  createScopeIndex,
  isGlobalCss,
  markTemplate,
  scopeAttribute,
  scopeCss,
  scopeMarker,
  scopeSelector,
  styleScope,
} from '../../src/vite/styles.js';

import type { MoteError } from '../../src/err-code/index.js';

const ROOT = '/project';

describe('скоуп модуля', () => {
  it('хэш общий у index.html и index.css одной папки', () => {
    expect(styleScope('src/pages/blog/index.html', ROOT)).toBe(styleScope('src/pages/blog/index.css', ROOT));
  });

  it('разные папки дают разные скоупы', () => {
    const cards = styleScope('src/components/cards/index.html', ROOT);
    const lists = styleScope('src/components/lists/index.html', ROOT);
    expect(cards).not.toBe(lists);
    expect(cards).toMatch(/^[0-9a-z]{6}$/);
  });

  it('значение детерминировано и не зависит от регистра диска', () => {
    expect(styleScope('src/pages/index.html', ROOT)).toBe(styleScope('src/pages/index.css', ROOT));
    expect(styleScope(`${ROOT}/src/pages/index.html`)).toBe(styleScope(`${ROOT}\\src\\pages\\index.html`));
  });

  it('имя атрибута строится один раз', () => {
    expect(scopeAttribute('3fj2ks')).toBe('data-m-3fj2ks');
    expect(scopeAttribute('data-m-3fj2ks')).toBe('data-m-3fj2ks');
  });
});

describe('область скоупинга', () => {
  const index = () =>
    createScopeIndex({
      dirs: ['src/pages', 'src/components'],
      exists: (file) => file.replaceAll('\\', '/').includes('src/pages/blog'),
      root: ROOT,
    });

  it('вне список папок стиль остаётся глобальным', () => {
    expect(index().of('src/styles/reset.css')).toBeNull();
    expect(index().of('src/index.css')).toBeNull();
  });

  it('стили подключаются к соседнему шаблону', () => {
    const built = index();
    const css = built.of('src/pages/blog/index.css');
    expect(css).not.toBeNull();
    expect(built.of('src/pages/blog/index.html')).toBe(css);
  });

  it('css без соседнего шаблона не скоупится', () => {
    expect(index().of('src/pages/about/index.css')).toBeNull();
  });

  it('лист, названный глобальным, не скоупится и под папкой скоупа (7.2)', () => {
    const built = createScopeIndex({
      dirs: ['src/pages', 'src/components'],
      exists: () => true,
      root: ROOT,
    });
    expect(built.of('src/pages/global.css')).toBeNull();
    expect(built.of('src/pages/layout.global.css')).toBeNull();
    // `.critical` говорит о доставке, а не о скоупе: `theme.global.critical.css` остаётся глобальным.
    expect(built.of('src/pages/theme.global.critical.css')).toBeNull();
    // Без маркера в имени лист — обычный лист модуля: и лэйаут папки, и лэйаут над ней (4, 7.2).
    expect(built.of('src/pages/layout.css')).not.toBeNull();
    expect(built.of('src/pages/layout.html')).not.toBeNull();
    expect(built.of('src/pages/blog/layout.html')).not.toBeNull();
  });

  it('имя глобального листа читается и без индекса (7.2)', () => {
    expect(isGlobalCss('src/global.css')).toBe(true);
    expect(isGlobalCss(`${ROOT}\\src\\theme.global.css`)).toBe(true);
    expect(isGlobalCss('src/global.critical.css')).toBe(true);
    expect(isGlobalCss('src/pages/global.css?used')).toBe(true);
    // Префикс `my-` — не суффикс `.global.css`: `my-global.css` остаётся листом модуля.
    expect(isGlobalCss('src/pages/my-global.css')).toBe(false);
    expect(isGlobalCss('src/pages/index.css')).toBe(false);
    expect(isGlobalCss('src/pages/layout.html')).toBe(false);
  });

  it('`.critical.css` — тот же модуль, что и разметка рядом (7.1)', () => {
    const built = index();
    expect(built.of('src/pages/blog/index.critical.css')).toBe(built.of('src/pages/blog/index.html'));
  });

  it('запрос с вопросом это тот же файл', () => {
    const built = index();
    expect(built.of('src/pages/blog/index.css?used')).toBe(built.of('src/pages/blog/index.css'));
  });

  it('таблица выданных скоупов собирается по ходу', () => {
    const built = index();
    built.of('src/pages/blog/index.css');
    built.of('src/pages/blog/index.html');
    expect([...built.scopes().keys()]).toEqual([built.of('src/pages/blog/index.css')]);
  });
});

describe('скоуп селектора', () => {
  const mark = (sel: string) => scopeSelector(sel, 'data-m-abc');

  it('достается до каждого составного селектора', () => {
    expect(mark('.a .b')).toBe('.a[data-m-abc] .b[data-m-abc]');
    expect(mark('h1, h2')).toBe('h1[data-m-abc], h2[data-m-abc]');
    expect(mark('.a > .b ~ .c')).toBe('.a[data-m-abc] > .b[data-m-abc] ~ .c[data-m-abc]');
  });

  it('маркер встаёт перед псевдоэлементом', () => {
    expect(mark('.a:hover::before')).toBe('.a:hover[data-m-abc]::before');
    expect(mark('.x::after')).toBe('.x[data-m-abc]::after');
    expect(mark('a::part(inner)')).toBe('a[data-m-abc]::part(inner)');
  });

  it('амперсанд не метится дважды', () => {
    expect(mark('&:hover')).toBe('&:hover');
    expect(mark('& .b')).toBe('& .b[data-m-abc]');
  });

  it('документ остаётся за глобальными стилями', () => {
    expect(mark('body.dark .card')).toBe('body.dark .card[data-m-abc]');
    expect(mark('html body .x')).toBe('html body .x[data-m-abc]');
    expect(mark(':root .y')).toBe(':root .y[data-m-abc]');
  });

  it(':global выходит из-под скоупа целиком', () => {
    expect(mark(':global(.third-party)')).toBe('.third-party');
    expect(mark(':global(.a .b)')).toBe('.a .b');
  });

  it('аргументы псевдокласса не переписываются', () => {
    // Маркер встаёт в конец compound: порядок простых селекторов внутри него свободен, а `:not(.b)` остаётся
    // тем, что написал автор — скоуп в его скобки не лезет.
    expect(mark('.a:not(.b)')).toBe('.a:not(.b)[data-m-abc]');
    expect(mark('li:nth-child(2n + 1)')).toBe('li:nth-child(2n + 1)[data-m-abc]');
  });

  it('второй проход ничего не меняет', () => {
    expect(mark(mark('.a .b'))).toBe('.a[data-m-abc] .b[data-m-abc]');
  });

  it('скобки и кавычки выживают', () => {
    expect(mark('a[href="x"]')).toBe('a[href="x"][data-m-abc]');
    expect(mark('*')).toBe('*[data-m-abc]');
  });
});

describe('скоуп stylesheet', () => {
  it('доходит до правил внутри @media и не лезет в @keyframes', () => {
    const out = scopeCss(
      `
      .a { color: red }
      @media (min-width: 5px) { .b { color: blue } }
      @keyframes spin { from { opacity: 0 } 50% { color: green } }
    `,
      'abc123',
    );
    expect(out).toContain('.a[data-m-abc123]');
    expect(out).toContain('.b[data-m-abc123]');
    expect(out).toContain('from {');
    expect(out).not.toContain('from[data-m');
    expect(out).not.toContain('50%[data-m');
  });

  it('вложенное правило метится своим селектором, а не родителем', () => {
    const out = scopeCss('.card { color: red; .title { color: green } &:hover { color: gold } }', 'abc123');
    expect(out).toContain('.card[data-m-abc123]');
    expect(out).toContain('.title[data-m-abc123]');
    expect(out).toContain('&:hover');
  });

  it('комментарии и объявления остаются на месте', () => {
    const out = scopeCss('/* keep */ .a { /* inner */ color: red !important }', 'abc123');
    expect(out).toContain('/* keep */');
    expect(out).toContain('/* inner */');
    expect(out).toContain('color: red !important');
  });

  it('разбитый файл называется, а не проглатывается', () => {
    try {
      scopeCss('.a { color:', 'abc123', { file: 'src/components/card/index.css' });
      throw new Error('трансформ должен был остановиться');
    } catch (error) {
      expect(isMoteError(error)).toBe(true);
      expect((error as MoteError).code).toBe('E_CSS_SYNTAX');
      expect((error as MoteError).details?.file).toBe('src/components/card/index.css');
    }
  });
});

describe('маркер в разметке', () => {
  const marked = (code: string) => {
    const parsed = parseTemplate(code, { file: 'card.html', keepComments: true });
    expect(parsed.diagnostics).toEqual([]);
    return markTemplate(parsed.source, parsed.nodes, 'abc123');
  };

  it('достается до каждого элемента шаблона', () => {
    const out = marked('<section><h1>Заголовок</h1><p>Текст</p></section>');
    expect(out.match(/data-m-abc123="abc123"/g)).toHaveLength(3);
    expect(out).toBe(
      '<section data-m-abc123="abc123"><h1 data-m-abc123="abc123">Заголовок</h1><p data-m-abc123="abc123">Текст</p></section>',
    );
  });

  it('самозакрывающийся и пустой теги остаются валидными', () => {
    expect(marked('<img src="a.png"><br>')).toBe('<img data-m-abc123="abc123" src="a.png"><br data-m-abc123="abc123">');
    expect(marked('<my-card></my-card>')).toBe('<my-card data-m-abc123="abc123"></my-card>');
  });

  it('служебные теги документа маркер не получают', () => {
    const out = marked('<div><script>var a = 1</script><style>.a{}</style><title>Нет</title></div>');
    expect(out).toBe(
      '<div data-m-abc123="abc123"><script>var a = 1</script><style>.a{}</style><title>Нет</title></div>',
    );
  });

  it('текст и выражения не сдвигаются', () => {
    const out = marked('<p>{ count } штук<!-- заметка --></p>');
    expect(out).toContain('<p data-m-abc123="abc123">{ count } штук<!-- заметка --></p>');
  });

  it('уже написанный маркер не удваивается', () => {
    expect(marked('<div data-m-abc123="abc123" class="x"></div>')).toBe('<div data-m-abc123="abc123" class="x"></div>');
  });

  it('разметка с маркером парится так же, как без него', () => {
    const out = marked('<ul><li m-for="p of posts" m-key="p.id">{ p.title }</li></ul>');
    const again = parseTemplate(out, { file: 'card.html', keepComments: true });
    expect(again.diagnostics).toEqual([]);
    expect(again.elements).toHaveLength(1);
    expect(again.nodes[0]!.kind).toBe('element');
  });

  it('рендер маркер не съедает (8)', () => {
    // 2.2 не выводит небулевой атрибут с пустым значением, поэтому маркеру нужно своё — иначе размеченный
    // шаблон доезжает до браузера без атрибута, и лист, который по нему подбирается, не совпадает ни с чем.
    const { html } = renderToString({ template: marked('<h1>Заголовок</h1>') }, {});
    expect(html).toContain('<h1 data-m-abc123="abc123">');
    expect(scopeMarker('abc123')).toBe('data-m-abc123="abc123"');
  });
});
