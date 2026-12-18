import { describe, expect, it } from 'vitest';

import { compileRoutes } from '../../src/router/matcher.js';
import { renderDocument, renderRoute } from '../../src/router/server.js';
import { inlineCss, renderStyleTags } from '../../src/router/styles.js';
import { createHandler } from '../../src/server/handler.js';

import type { RouteRecord } from '../../src/router/matcher.js';

/**
 * Стили собранного документа (7.4): какой лист считается критическим, в каком порядке они попадают в
 * `<head>` и что делает обработчик, когда лист прочитать нечем. Разбор CSS здесь не проверяется — рути
 * знает только имена файлов, маркеры ставит сборка (7.1).
 */
const ROUTES: RouteRecord[] = [
  {
    component: { critical: true, head: '<title>Блог</title>', template: '<article class="post">текст</article>' },
    layout: { template: '<div m-outlet></div>' },
    layoutStyle: '/src/pages/blog/layout.css',
    path: '/blog',
    style: '/src/pages/blog/index.css',
  },
  {
    component: { template: '<h1>дом</h1>' },
    path: '/',
    style: '/src/pages/index.css',
  },
  {
    component: { template: '<p>никого</p>' },
    path: '/lost',
    style: '/src/pages/lost.css',
  },
];

const render = async (url: string) => renderRoute(url, { routes: ROUTES, table: compileRoutes(ROUTES) });

describe('collectRouteSheets', () => {
  it('лист уровня идёт от внешнего layout к странице', async () => {
    const result = await render('/blog');
    expect(result.sheets.map((s) => s.file)).toEqual(['/src/pages/blog/layout.css', '/src/pages/blog/index.css']);
    expect(result.sheets.map((s) => s.critical)).toEqual([false, true]);
  });

  it('один файл цепочки называется один раз (7.4)', async () => {
    // Layout и страница одной папки делят файл, если так записано в таблице: тег всё равно один.
    const shared: RouteRecord[] = [
      {
        component: { template: '<p>x</p>' },
        layout: { template: '<div m-outlet></div>' },
        layoutStyle: '/src/pages/x/index.css',
        path: '/x',
        style: '/src/pages/x/index.css',
      },
    ];
    const result = await renderRoute('/x', { routes: shared });
    expect(result.sheets).toHaveLength(1);
  });

  it('404 не называет ни одного листа', async () => {
    const result = await renderRoute('/nowhere', { routes: ROUTES, strict: false });
    expect(result.status).toBe(404);
    expect(result.sheets).toEqual([]);
  });
});

describe('renderStyleTags', () => {
  it('лист с текстом становится `<style>`, без текста — ссылкой', () => {
    expect(
      renderStyleTags([
        { css: 'p{color:red}', file: 'a.css' },
        { file: 'b.css', url: '/b.css' },
      ]),
    ).toBe('<style>p{color:red}</style>\n<link rel="stylesheet" href="/b.css">');
  });

  it('первое имя держит место, поздний текст его дополняет', () => {
    expect(
      renderStyleTags([
        { file: 'a.css', url: '/a.css' },
        { css: 'p{color:blue}', file: 'a.css' },
      ]),
    ).toBe('<style>p{color:blue}</style>');
  });

  it('пустой лист не превращается в пустой тег', () => {
    expect(renderStyleTags([{ file: 'a.css' }])).toBe('');
  });

  it('`inline: false` при тексте всё равно отдаёт ссылку', () => {
    expect(renderStyleTags([{ css: 'p{}', file: 'a.css', inline: false, url: '/a.css' }])).toBe(
      '<link rel="stylesheet" href="/a.css">',
    );
  });

  it('скрипт внутри CSS не закрывает элемент (7.4)', () => {
    expect(inlineCss('a{content:"</script>"}')).toBe('a{content:"<\\/script>"}');
    expect(renderStyleTags([{ css: 'a{content:"</style>"}', file: 'a.css' }])).toBe(
      '<style>a{content:"<\\/style>"}</style>',
    );
  });

  it('url экранируется, потому что имя файла чужое', () => {
    expect(renderStyleTags([{ file: 'a.css', url: '/a.css?x=1&y="<>"' }])).toBe(
      '<link rel="stylesheet" href="/a.css?x=1&amp;y=&quot;&lt;&gt;&quot;">',
    );
  });
});

describe('renderDocument', () => {
  it('стили идут сразу за charset, раньше остального head', async () => {
    const result = await render('/blog');
    const doc = renderDocument(result, {
      head: '<meta name="theme-color" content="#000">',
      styles: '<style>p{color:red}</style>',
    });
    const head = doc.slice(doc.indexOf('<head>'), doc.indexOf('</head>'));
    expect(head.indexOf('<meta charset="utf-8">')).toBeLessThan(head.indexOf('<style>'));
    expect(head.indexOf('<style>')).toBeLessThan(head.indexOf('<title>'));
    expect(head.indexOf('<title>')).toBeLessThan(head.indexOf('theme-color'));
  });

  it('без `styles` в head не появляется ни тега, ни пустой строки', async () => {
    const doc = renderDocument(await render('/'));
    expect(doc).toContain('<head>\n<meta charset="utf-8">\n</head>');
  });
});

describe('createHandler', () => {
  const buildRequest = (url: string): Request => ({ headers: new Headers(), method: 'GET', url }) as unknown as Request;

  it('строка `styles` уходит в head как написана', async () => {
    const handler = createHandler({ routes: ROUTES, styles: '<link rel="stylesheet" href="/global.css">' });
    const doc = await (await handler(buildRequest('http://x/'))).text();
    expect(doc).toContain('<meta charset="utf-8">\n<link rel="stylesheet" href="/global.css">');
  });

  it('функция получает листы смонтированной цепочки (7.4)', async () => {
    const seen: string[] = [];
    const handler = createHandler({
      routes: ROUTES,
      styles(sheets) {
        seen.push(...sheets.map((s) => `${s.file}:${s.critical ? 'крит' : 'обыч'}`));
        return sheets.map((s) => `<link rel="stylesheet" href="${s.file}">`).join('\n');
      },
    });
    const doc = await (await handler(buildRequest('http://x/blog'))).text();
    expect(seen).toEqual(['/src/pages/blog/layout.css:обыч', '/src/pages/blog/index.css:крит']);
    expect(doc).toContain('<link rel="stylesheet" href="/src/pages/blog/index.css">');
  });

  it('каждый url спрашивает только свои листы (7.4)', async () => {
    const asked: string[][] = [];
    const handler = createHandler({
      routes: ROUTES,
      styles(sheets) {
        asked.push(sheets.map((s) => s.file));
        return '';
      },
    });
    const response = await handler(buildRequest('http://x/lost'));
    expect(response.status).toBe(200);
    expect(asked).toEqual([['/src/pages/lost.css']]);
    // Другой url — другая цепочка: чужого листа в запросе не появляется.
    await handler(buildRequest('http://x/'));
    expect(asked[1]).toEqual(['/src/pages/index.css']);
  });

  it('await для асинхронного коллектора не ломает ответ', async () => {
    const handler = createHandler({ routes: ROUTES, styles: async (sheets) => `<i>${sheets.length}</i>` });
    const doc = await (await handler(buildRequest('http://x/blog'))).text();
    expect(doc).toContain('<i>2</i>');
  });
});
