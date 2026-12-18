import { describe, expect, it } from 'vitest';

import { MoteError } from '../../src/err-code/index.js';
import {
  compilePath,
  compileRoutes,
  DATA_MARK,
  markDataUrl,
  matchRoute,
  splitUrl,
  unmarkDataUrl,
} from '../../src/router/matcher.js';

import type { RouteRecord } from '../../src/router/matcher.js';

const chain = (routes: RouteRecord[], url: string) => matchRoute(compileRoutes(routes), url);

const code = (run: () => unknown): string => {
  try {
    run();
  } catch (err) {
    return err instanceof MoteError ? err.code : `не MoteError: ${String(err)}`;
  }
  return 'броска не было';
};

const ids = (routes: RouteRecord[], url: string) => chain(routes, url)?.levels.map((l) => l.id) ?? null;

/**
 * Матчинг (5): цепочка уровней из url, без компонента и без DOM. Здесь проверяется то, на чём потом
 * строится точечное обновление — `id` уровня и то, какие параметры уровню вообще видны.
 */
const table = (...routes: RouteRecord[]) => compileRoutes(routes);

describe('compilePath', () => {
  it('скобки и двоеточие — один и тот же сегмент', () => {
    expect(compilePath('/blog/[slug]')).toEqual([
      { literal: 'blog', name: null },
      { literal: null, name: 'slug' },
    ]);
    expect(compilePath('/blog/:slug')).toEqual(compilePath('/blog/[slug]'));
  });

  it('корень — пустой список сегментов', () => {
    expect(compilePath('/')).toEqual([]);
  });

  it('без ведущего слэша путь не роут', () => {
    expect(code(() => compilePath('blog'))).toBe('E_ROUTE_PATH');
  });

  it('пустой и точечный сегмент — опечатка, а не литерал', () => {
    expect(code(() => compilePath('/blog//post'))).toBe('E_ROUTE_PATH');
    expect(code(() => compilePath('/blog/./post'))).toBe('E_ROUTE_PATH');
  });

  it('сегмент со скобкой, но без имени, не притворяется динамическим', () => {
    expect(code(() => compilePath('/blog/[slug'))).toBe('E_ROUTE_PATH');
    expect(code(() => compilePath('/blog/*'))).toBe('E_ROUTE_PATH');
  });

  it('одно имя дважды в одном паттерне — конфликт', () => {
    expect(code(() => compilePath('/blog/:id/:id'))).toBe('E_ROUTE_PARAM_CONFLICT');
  });
});

describe('compileRoutes', () => {
  it('запись без страницы и без layout нечем рендерить', () => {
    expect(code(() => compileRoutes([{ path: '/blog' }]))).toBe('E_ROUTE_SOURCE');
  });

  it('запись только с обёрткой проходит compileRoutes', () => {
    // Глубина 0 и без того есть у каждой цепочки: обёртка — её источник, а не страница (4).
    expect(() => table({ path: '/', shell: 'shell' })).not.toThrow();
    expect(code(() => table({ path: '/' }))).toBe('E_ROUTE_SOURCE');
  });

  it('обёртка глубже корня — ошибка, а не второй wrapper', () => {
    // Обёртка добавляется к каждой цепочке, поэтому у `/blog` она значила бы то же, что у `/`, — две копии (4).
    expect(code(() => table({ component: 'blog', path: '/blog', shell: 'shell' }))).toBe('E_ROUTE_SHELL');
  });

  it('две записи на один путь — ошибка, а не гонка', () => {
    expect(
      code(() =>
        compileRoutes([
          { component: 'a', path: '/about' },
          { component: 'b', path: '/about' },
        ]),
      ),
    ).toBe('E_ROUTE_DUPLICATE');
    // `[slug]` и `:slug` — один путь в разных записях.
    expect(
      code(() =>
        compileRoutes([
          { component: 'a', path: '/blog/[slug]' },
          { component: 'b', path: '/blog/:slug' },
        ]),
      ),
    ).toBe('E_ROUTE_DUPLICATE');
  });
});

describe('matchRoute', () => {
  // Как пишет конвенция файлов (4): layout принадлежит записи своей папки, а уровни выше него приходят из
  // префиксов пути. `layout` у `/blog/[slug]` — это `blog/[slug]/layout.html`, а не `blog/layout.html`.
  const PLAIN: RouteRecord[] = [
    { component: 'about', path: '/about' },
    { component: 'blog-index', layout: 'blog', path: '/blog' },
    { component: 'blog-post', path: '/blog/[slug]' },
    { component: 'blog-latest', path: '/blog/latest' },
  ];
  const ROUTES: RouteRecord[] = [{ component: 'home', layout: 'root', path: '/' }, ...PLAIN];

  it('страница под layout — два уровня, внешний первым', () => {
    expect(ids(PLAIN, '/blog')).toEqual(['layout:/blog', 'page:/blog']);
  });

  it('layout корня обнимает всю таблицу', () => {
    expect(ids(ROUTES, '/about')).toEqual(['layout:/', 'page:/about']);
    expect(ids(ROUTES, '/blog/post-1')).toEqual(['layout:/', 'layout:/blog', 'page:/blog/:slug']);
  });

  it('родительская страница не оборачивает дочернюю', () => {
    // `/blog` и `/blog/[slug]` — соседи: level-цепочка для поста не содержит page:/blog.
    const levels = chain(ROUTES, '/blog/post-1')?.levels ?? [];
    expect(levels.some((l) => l.id === 'page:/blog')).toBe(false);
    expect(levels.map((l) => l.kind)).toEqual(['layout', 'layout', 'page']);
  });

  it('у корня свой уровень даже без сегментов', () => {
    expect(ids(ROUTES, '/')).toEqual(['layout:/', 'page:/']);
    expect(ids(PLAIN, '/')).toBeNull();
  });

  it('литерал важнее динамического сегмента', () => {
    expect(chain(ROUTES, '/blog/latest')?.levels.at(-1)?.id).toBe('page:/blog/latest');
  });

  it('параметры достаются только тем уровням, которые их матчат', () => {
    const [root, blog, page] = chain(ROUTES, '/blog/post-1')?.levels ?? [];
    expect(root?.params).toEqual({});
    expect(blog?.params).toEqual({});
    expect(page?.params).toEqual({ slug: 'post-1' });
  });

  it('layout собственной папки встаёт внутрь префиксного', () => {
    const nested = [
      { layout: 'blog-layout', path: '/blog' },
      { component: 'blog-post', layout: 'post-layout', path: '/blog/[slug]' },
    ];
    expect(ids(nested, '/blog/post-1')).toEqual(['layout:/blog', 'layout:/blog/:slug', 'page:/blog/:slug']);
  });

  it('параметр динамического префикса виден layout ниже него', () => {
    const deep = table(
      { component: 'tenant-page', layout: 'tenant-layout', path: '/x/[tenant]' },
      { component: 'users-page', layout: 'users-layout', path: '/x/[tenant]/users' },
    );
    const levels = matchRoute(deep, '/x/acme/users')?.levels ?? [];
    expect(levels.map((l) => l.id)).toEqual(['layout:/x/:tenant', 'layout:/x/:tenant/users', 'page:/x/:tenant/users']);
    expect(levels[0]?.params).toEqual({ tenant: 'acme' });
    expect(levels[2]?.params).toEqual({ tenant: 'acme' });
  });

  it('одно имя на разных глубинах одной цепочки — конфликт', () => {
    // В одном паттерне имя ловится раньше, на compilePath.
    expect(code(() => compilePath('/shop/[id]/b/[id]'))).toBe('E_ROUTE_PARAM_CONFLICT');
    // А здесь два разных паттерна связывают `id` с разными значениями.
    const far = [
      { layout: 'a-layout', path: '/a/[id]' },
      { component: 'leaf', path: '/a/x/b/[id]' },
    ];
    expect(code(() => chain(far, '/a/x/b/y'))).toBe('E_ROUTE_PARAM_CONFLICT');
    // То же имя и то же значение — не конфликт.
    expect(chain(far, '/a/x/b/x')?.params).toEqual({ id: 'x' });
  });

  it('несовпадение — null, а не пустая цепочка', () => {
    expect(chain(ROUTES, '/nope')).toBeNull();
    expect(chain([{ layout: 'only-layout', path: '/blog/[slug]' }], '/blog')).toBeNull();
  });

  it('query и hash остаются при матче, но не в пути', () => {
    const hit = chain(ROUTES, '/blog/post-1?utm=x#comments');
    expect(hit?.path).toBe('/blog/post-1');
    expect(hit?.query).toBe('?utm=x');
    expect(hit?.hash).toBe('#comments');
    expect(hit?.url).toBe('/blog/post-1?utm=x#comments');
  });

  it('слэш на конце и абсолютный url не ломают матчинг', () => {
    expect(chain(ROUTES, '/blog/')?.path).toBe('/blog');
    expect(chain(ROUTES, 'http://localhost:5173/blog/post-1')?.levels.at(-1)?.id).toBe('page:/blog/:slug');
  });

  it('имя уровня стабильно: один entry — один id', () => {
    // Навигация сравнивает именно id: одинаковые цепочки — это одинаковые уровни (5).
    expect(ids(ROUTES, '/blog/post-1')).toEqual(ids(ROUTES, '/blog/post-2'));
  });

  it('процентное кодирование сегмента становится значением', () => {
    expect(chain(ROUTES, '/blog/post%20one')?.params.slug).toBe('post one');
    expect(chain(ROUTES, '/blog/%ZZ')?.params.slug).toBe('%ZZ');
  });
});

describe('обёртка сайта (4)', () => {
  const SHELL: RouteRecord[] = [
    { component: 'home', layout: 'root', path: '/', shell: 'shell' },
    { component: 'about', path: '/about' },
    { component: 'post', path: '/blog/[slug]' },
  ];

  it('обёртка впереди каждой цепочки, включая свою', () => {
    expect(ids(SHELL, '/')).toEqual(['shell:/', 'layout:/', 'page:/']);
    expect(ids(SHELL, '/about')).toEqual(['shell:/', 'layout:/', 'page:/about']);
    expect(ids(SHELL, '/blog/post-1')).toEqual(['shell:/', 'layout:/', 'page:/blog/:slug']);
  });

  it('два wrapper-а одной цепочки различаются id: layout папки остаётся своим уровнем', () => {
    const levels = chain(SHELL, '/about')?.levels ?? [];
    expect(levels.map((l) => l.kind)).toEqual(['layout', 'layout', 'page']);
    expect(levels.map((l) => l.source)).toEqual(['shell', 'root', 'about']);
  });

  it('обёртка без своей страницы обнимает и чужой url', () => {
    const only: RouteRecord[] = [
      { path: '/', shell: 'shell' },
      { component: 'about', path: '/about' },
    ];
    expect(ids(only, '/about')).toEqual(['shell:/', 'page:/about']);
    // Сама по себе обёртка ничего не роутит: `/` без страницы и без layout рендерит обёртку (4).
    expect(ids([{ path: '/', shell: 'shell' }], '/')).toEqual(['shell:/']);
  });

  it('обёртка получает лист, loader и отметку сервера своей таблицей (6, 7, 8.5)', () => {
    const levels =
      chain(
        [
          {
            component: 'home',
            path: '/',
            shell: 'shell',
            shellLoader: () => Promise.resolve({}),
            shellServer: true,
            shellStyle: 'src/layout.css',
          },
        ],
        '/',
      )?.levels ?? [];
    expect(levels.map((l) => l.server)).toEqual([true, undefined]);
    expect(levels[0]?.style).toBe('src/layout.css');
    expect(typeof levels[0]?.loader).toBe('function');
    // Обёртка — уровень layout, а не отдельный вид: интерпретатору хватает outlet того же смысла (2.13).
    expect(levels[0]?.kind).toBe('layout');
  });

  it('params глубины 0 пусты и у обёртки, и у layout корня', () => {
    const levels = chain(SHELL, '/blog/post-1')?.levels ?? [];
    expect(levels[0]?.params).toEqual({});
  });
});

describe('splitUrl', () => {
  it('разносит три части и снимает origin', () => {
    expect(splitUrl('http://x.test/a/b?c=1#d')).toEqual({ hash: '#d', pathname: '/a/b', search: '?c=1' });
    expect(splitUrl('/a')).toEqual({ hash: '', pathname: '/a', search: '' });
    expect(splitUrl('/')).toEqual({ hash: '', pathname: '/', search: '' });
    expect(splitUrl('')).toEqual({ hash: '', pathname: '/', search: '' });
  });
});

describe('маркер данных (8.5)', () => {
  it('ставится к любому адресу и становится перед hash', () => {
    expect(markDataUrl('/blog')).toBe('/blog?mote=data');
    expect(markDataUrl('/blog?q=x')).toBe('/blog?q=x&mote=data');
    expect(markDataUrl('/blog?q=x#top')).toBe('/blog?q=x&mote=data#top');
    expect(markDataUrl('http://x.test:5173/blog')).toBe('/blog?mote=data');
    expect(DATA_MARK).toBe('mote=data');
  });

  it('снимается, а остальной query остаётся байт в байт', () => {
    expect(unmarkDataUrl('/blog?mote=data')).toEqual({ data: true, url: '/blog' });
    expect(unmarkDataUrl('/blog?q=a&mote=data&tag=b')).toEqual({ data: true, url: '/blog?q=a&tag=b' });
    expect(unmarkDataUrl('/blog?mote=data&q=%D0%BA%D0%B0%D1%88#x')).toEqual({
      data: true,
      url: '/blog?q=%D0%BA%D0%B0%D1%88#x',
    });
    // Без флага текст не трогается: перекодировать то, чего не просили, — значит испортить чужой url.
    expect(unmarkDataUrl('/blog?q=a%20b&r=+')).toEqual({ data: false, url: '/blog?q=a%20b&r=+' });
    expect(unmarkDataUrl('http://x.test/blog?q=1')).toEqual({ data: false, url: 'http://x.test/blog?q=1' });
    // Имя параметра наше, значение — только `data`: всё остальное остаётся проекту.
    expect(unmarkDataUrl('/blog?mote=other').data).toBe(false);
  });

  it('уровень получает отметку таблицы, а не своё loader-предание', () => {
    const marked = chain(
      [{ component: 'page', layout: 'layout', layoutServer: true, path: '/blog', server: true }],
      '/blog',
    );
    expect(marked?.levels.map((l) => l.server)).toEqual([true, true]);
    // Таблица, в которой лежат настоящие loader-ы, — серверная половина: клиент по ней спрашивать не идёт.
    const hand = chain([{ component: 'page', loader: () => Promise.resolve({}), path: '/x' }], '/x');
    expect(hand?.levels[0]?.server).toBeUndefined();
    expect(chain([{ component: 'page', path: '/y' }], '/y')?.levels[0]?.server).toBeUndefined();
  });
});
