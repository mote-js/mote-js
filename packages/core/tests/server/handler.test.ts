/**
 * Обработчик запроса (6): middleware → load → render. Проверяется порядок и то, что ответ остаётся одним
 * `Response`: куки уходят и с страницей, и с редиректом, а заблокированный запрос не успевает ничего прочитать
 * из базы.
 */

import { describe, expect, it } from 'vitest';

import { DATA_ELEMENT_ID, decodeLoadData } from '../../src/renderer/index.js';
import { compileRoutes } from '../../src/router/index.js';
import { createHandler } from '../../src/server/handler.js';
import { defineLoader, redirect } from '../../src/server/load.js';
import { defineMiddleware } from '../../src/server/middleware.js';

import type { RouteRecord } from '../../src/router/matcher.js';

/**
 * Запрос подставляется объектом, а не `new Request`: и happy-dom, и undici снимают `Cookie` как запрещённый
 * заголовок fetch, а handler'у нужны только `url`, `method` и `headers` (6).
 */
const buildRequest = (url: string, init: { body?: string; cookie?: string; method?: string } = {}): Request =>
  ({
    headers: new Headers(init.cookie ? { cookie: init.cookie } : {}),
    method: init.method ?? 'GET',
    url,
    // Тело — текст, а не поток: loader'у формы важно прочитать поля, а не разбирать chunked-соединение (8.5).
    ...(init.body === undefined ? {} : { text: async () => init.body ?? '' }),
  }) as unknown as Request;

// Что записали через форму: тот же массив читается следующим запросом (8.5).
const notes: string[] = [];
const seen = { posts: 0, side: 0 };

const ROUTES: RouteRecord[] = [
  {
    component: { head: '<title>Главная</title>', template: '<h1>home</h1>' },
    path: '/',
  },
  {
    component: {
      head: '<title>Блог</title>',
      template: '<ul><li m-for="p of data?.posts ?? []" m-key="p.title">{p.title}</li></ul>',
    },
    layout: {
      template: '<div class="site"><span>{data?.count ?? "нет"}</span><div class="hole" m-outlet></div></div>',
    },
    layoutLoader: { load: defineLoader(async () => ({ count: 2 })) },
    loader: {
      load: defineLoader(async () => {
        seen.posts += 1;
        return { posts: [{ title: 'Первый' }, { title: 'Второй' }] };
      }),
    },
    path: '/blog',
  },
  {
    component: { template: '<p>панель</p>' },
    loader: {
      load: defineLoader(async () => {
        seen.side += 1;
        return { rows: 1 };
      }),
      middleware: defineMiddleware(async (ctx) =>
        ctx.cookies.get('session') ? undefined : new Response(null, { status: 401 }),
      ),
    },
    // Страница, чей server-модуль сам решает, что доступа нет (6).
    path: '/admin',
  },
  {
    component: { template: '<p>куда-то</p>' },
    loader: defineLoader(async (ctx) => {
      ctx.cookies.set('visit', 'yes', { httpOnly: true });
      return { here: true };
    }),
    path: '/away',
  },
  {
    component: { template: '<p>пока</p>' },
    loader: defineLoader(async (ctx) => {
      ctx.cookies.set('left', '1');
      throw redirect('/blog');
    }),
    // Редирект после записи куки: ответ короткий, но Set-Cookie всё равно обязан уйти (6).
    path: '/bye',
  },
  {
    component: { template: '<p>сломано</p>' },
    loader: defineLoader(async () => {
      throw new Error('db down');
    }),
    path: '/broken',
  },
  {
    component: { template: '<p>{data?.url}</p>' },
    loader: defineLoader(async (ctx) => ({
      method: ctx.method,
      path: ctx.path,
      query: [...ctx.query.keys()],
      url: ctx.url,
    })),
    // Флаг `?mote=data` принадлежит транспорту: loader обязан видеть адрес без него (8.5).
    path: '/echo',
    server: true,
  },
  {
    component: { template: '<ul><li m-for="n of data?.rows ?? []" m-key="n">{n}</li></ul>' },
    loader: defineLoader(async (ctx) => {
      if (ctx.method === 'POST') {
        notes.push(new URLSearchParams(await ctx.request.text()).get('note') ?? 'пусто');
      }
      return { rows: [...notes] };
    }),
    // Запись: loader читает метод, а режим данных отдаёт то, что страница покажет после неё (8.5).
    path: '/notes',
    server: true,
  },
  {
    component: { template: '<p>секрет</p>' },
    loader: defineLoader(async (ctx) => {
      if (!ctx.cookies.get('session')) {
        throw redirect('/login-target');
      }
      return { open: true };
    }),
    // Защита, отвечающая редиректом на вопрос о данных: `fetch` развернёт его сам (8.5).
    path: '/guarded',
  },
];

const handler = createHandler({ routes: ROUTES });
// Разметка сравнивается без якорей гидрации: тест проверяет данные, а не то, как клиент найдёт узлы.
const plain = createHandler({ hydrate: false, routes: ROUTES });

describe('createHandler', () => {
  it('данные load попадают и в разметку, и в элемент `__data__`', async () => {
    const out = await plain(buildRequest('http://site/blog'));
    const page = await out.text();
    expect(out.status).toBe(200);
    expect(out.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(page).toContain('<li>Первый</li><li>Второй</li>');
    expect(page).toContain(`id="${DATA_ELEMENT_ID}"`);
    expect(page).toContain('"page:/blog":{"posts":[{"title":"Первый"}');
  });

  it('load вызывается один раз на запрос', async () => {
    const before = seen.posts;
    await handler(buildRequest('http://site/blog'));
    expect(seen.posts).toBe(before + 1);
  });

  it('layout видит свои данные, но не данные страницы', async () => {
    const page = await (await plain(buildRequest('http://site/blog'))).text();
    // `posts` у уровня страницы: наружный уровень их не получает, хотя данные одного запроса рядом.
    expect(page).toContain('<span>2</span><div class="hole"><ul><li>Первый</li>');
  });

  it('куки писателя уходят и с страницей, и с редиректом', async () => {
    const out = await handler(buildRequest('http://site/away'));
    expect(out.status).toBe(200);
    expect(String(out.headers.get('set-cookie'))).toContain('visit=yes');
    expect(String(out.headers.get('set-cookie'))).toContain('HttpOnly');
    const moved = await handler(buildRequest('http://site/bye'));
    expect(moved.status).toBe(302);
    expect(moved.headers.get('location')).toBe('/blog');
    expect(String(moved.headers.get('set-cookie'))).toContain('left=1');
  });

  it('server-модуль страницы может её и защитить, и накормить', async () => {
    const blocked = await handler(buildRequest('http://site/admin'));
    expect(blocked.status).toBe(401);
    expect(seen.side).toBe(0);
    const open = await handler(buildRequest('http://site/admin', { cookie: 'session=abc' }));
    expect(open.status).toBe(200);
    expect(await open.text()).toContain('панель');
    expect(seen.side).toBe(1);
  });

  it('глобальный middleware идёт раньше защиты страницы и её load', async () => {
    const order: string[] = [];
    const guarded = createHandler({
      middleware: defineMiddleware(async (ctx, next) => {
        order.push(`глобальный:${ctx.path}`);
        return next();
      }),
      routes: ROUTES,
    });
    const out = await guarded(buildRequest('http://site/blog'));
    expect(out.status).toBe(200);
    expect(order).toEqual(['глобальный:/blog']);
  });

  it('unknown url — 404 текстом, а не бросок', async () => {
    const out = await handler(buildRequest('http://site/nope'));
    expect(out.status).toBe(404);
    expect(await out.text()).toBe('Not Found');
  });

  it('неизвестный путь можно отдать проекту', async () => {
    const custom = createHandler({
      notFound: async (ctx) => new Response(`нет пути ${ctx.path}`, { headers: { 'x-kind': 'empty' }, status: 404 }),
      routes: ROUTES,
    });
    const out = await custom(buildRequest('http://site/nope'));
    expect(out.headers.get('x-kind')).toBe('empty');
    expect(await out.text()).toBe('нет пути /nope');
  });

  it('ошибка в load не остаётся голой Exception, а становится 500', async () => {
    const out = await handler(buildRequest('http://site/broken'));
    expect(out.status).toBe(500);
    expect(await out.text()).toBe('Internal Server Error');
    const told: string[] = [];
    const withHook = createHandler({
      async onError(error, ctx) {
        told.push(`${ctx.path}:${(error as Error).message}`);
        return new Response('сбой', { status: 503 });
      },
      routes: ROUTES,
    });
    const second = await withHook(buildRequest('http://site/broken'));
    expect(second.status).toBe(503);
    expect(told).toEqual(['/broken:db down']);
  });

  it('таблица собирается один раз, а не на каждый запрос', async () => {
    const table = compileRoutes(ROUTES);
    const once = createHandler({ routes: ROUTES, table });
    // Маршрут добавлен уже после создания handler'а: своё он обязан не увидеть.
    ROUTES.push({ component: { template: '<p>позже</p>' }, path: '/later' });
    try {
      expect((await once(buildRequest('http://site/later'))).status).toBe(404);
      expect((await handler(buildRequest('http://site/later'))).status).toBe(404);
    } finally {
      ROUTES.pop();
    }
    expect((await once(buildRequest('http://site/blog'))).status).toBe(200);
  });

  it('документ получает entry, lang и заголовок цепочки', async () => {
    const withEntry = createHandler({ entry: '/src/main.ts', lang: 'ru', routes: ROUTES });
    const page = await (await withEntry(buildRequest('http://site/blog'))).text();
    expect(page).toContain('<html lang="ru">');
    expect(page).toContain('<script type="module" src="/src/main.ts"></script>');
    expect(page).toContain('<title>Блог</title>');
    expect(page.split('<title>').length - 1).toBe(1);
  });
});

describe('режим данных `?mote=data` (8.5)', () => {
  it('флаг не доходит ни до url, ни до query loader-а', async () => {
    const out = await handler(buildRequest('http://site/echo?q=1&mote=data&tag=x'));
    expect(out.status).toBe(200);
    expect(out.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expect(out.headers.get('cache-control')).toBe('no-store');
    expect(decodeLoadData(await out.text())['page:/echo']).toEqual({
      method: 'GET',
      path: '/echo',
      query: ['q', 'tag'],
      url: '/echo?q=1&tag=x',
    });
  });

  it('разметки в ответе нет, а карта — та же, что лёглась бы в `__data__`', async () => {
    const asked = await (await handler(buildRequest('http://site/blog?mote=data'))).text();
    expect(asked).not.toContain('<li>');
    const doc = await (await plain(buildRequest('http://site/blog'))).text();
    const embedded = /<script type="application\/json" id="__data__">([\s\S]*?)<\/script>/.exec(doc)?.[1] ?? '';
    expect(embedded).not.toBe('');
    const loaded = JSON.parse(asked) as Record<string, unknown>;
    expect(loaded).toEqual(JSON.parse(embedded));
    // Оба уровня цепочки приезжают одним ответом: layout и страница — это два id (6).
    expect(Object.keys(loaded).sort()).toEqual(['layout:/blog', 'page:/blog']);
  });

  it('запись идёт через тот же url, а данные отвечают уже после неё', async () => {
    const written = await handler(
      buildRequest('http://site/notes?mote=data', { body: 'note=%D0%B1%D0%BE%D1%80%D1%89', method: 'POST' }),
    );
    expect(written.status).toBe(200);
    expect(decodeLoadData(await written.text())['page:/notes']).toEqual({ rows: ['борщ'] });
    // Тот же путь без флага рисует страницу с записанной строкой: loader видел метод в обоих случаях (6).
    expect(await (await plain(buildRequest('http://site/notes'))).text()).toContain('<li>борщ</li>');
  });

  it('редирект остаётся редиректом, а не превращается в карту', async () => {
    const out = await handler(buildRequest('http://site/guarded?mote=data'));
    expect(out.status).toBe(302);
    expect(out.headers.get('location')).toBe('/login-target');
    expect(await out.text()).toBe('');
  });

  it('куки писателя уходят и с ответа данными', async () => {
    const out = await handler(buildRequest('http://site/away?mote=data'));
    expect(out.status).toBe(200);
    expect(String(out.headers.get('set-cookie'))).toContain('visit=yes');
    expect(decodeLoadData(await out.text())).toEqual({ 'page:/away': { here: true } });
  });

  it('404 и 500 в режиме данных отвечают как проекту вздумается', async () => {
    expect(await (await handler(buildRequest('http://site/nope?mote=data'))).text()).toBe('Not Found');
    expect((await handler(buildRequest('http://site/nope?mote=data'))).status).toBe(404);
    expect((await handler(buildRequest('http://site/broken?mote=data'))).status).toBe(500);
    const seenUrl: string[] = [];
    const own = createHandler({
      async notFound(ctx) {
        seenUrl.push(ctx.url);
        return new Response('нет', { status: 404 });
      },
      routes: ROUTES,
    });
    // Проект видит адрес без флага и здесь: `notFound` получает тот же url, что и loader (8.5).
    expect(await (await own(buildRequest('http://site/nope?mote=data'))).text()).toBe('нет');
    expect(seenUrl).toEqual(['/nope']);
  });
});
