import { describe, expect, it } from 'vitest';

import { MoteError } from '../../src/err-code/index.js';
import { createCookieJar } from '../../src/server/cookies.js';
import {
  checkLoadedData,
  defineLoader,
  isLoader,
  isResponse,
  redirect,
  resolveServerModule,
  runLoader,
} from '../../src/server/load.js';

import type { LoadContext } from '../../src/server/load.js';

/**
 * Контракт `load` (6): чем бы таблица ни называла серверный модуль, наружу выходит одна форма — данные уровня
 * или `Response`. Проверяется и то, и другое: страницы пишут `throw new Response(...)`, а тесты предпочитают
 * `return redirect(...)`, и обе формы должны означать одно.
 */
const code = (run: () => unknown): string => {
  try {
    run();
  } catch (err) {
    return err instanceof MoteError ? err.code : `не MoteError: ${String(err)}`;
  }
  return 'броска не было';
};

const context = (over: Partial<LoadContext> = {}): LoadContext => ({
  cookies: createCookieJar('session=abc').cookies,
  headers: new Headers({ 'x-kind': 'test' }),
  method: 'GET',
  params: { slug: 'one' },
  path: '/blog/one',
  query: new URLSearchParams('page=2'),
  request: { url: 'http://x/blog/one' } as Request,
  route: { id: 'page:/blog/:slug', kind: 'page', path: '/blog/:slug' },
  url: '/blog/one?page=2',
  ...over,
});

describe('defineLoader', () => {
  it('метка отличает loader от импорта модуля', () => {
    const loader = defineLoader(async () => ({ a: 1 }));
    expect(isLoader(loader)).toBe(true);
    // Таблица клиента держит `() => import('./index.server.ts')` — это тоже функция, но не loader.
    expect(isLoader(() => import('../../src/server/load.js'))).toBe(false);
    expect(isLoader(null)).toBe(false);
  });

  it('метка не перечисляется: модуль страницы остаётся её кодом', () => {
    const loader = defineLoader(async () => ({}));
    expect(Object.keys(loader)).toEqual([]);
  });
});

describe('resolveServerModule', () => {
  it('пустая ссылка — пустой модуль', async () => {
    expect(await resolveServerModule(null)).toEqual({ load: null, middleware: null, prerender: null });
    expect(await resolveServerModule(undefined)).toEqual({ load: null, middleware: null, prerender: null });
  });

  it('сам loader читается без импорта', async () => {
    const loader = defineLoader(async () => ({ ok: true }));
    expect((await resolveServerModule(loader)).load).toBe(loader);
  });

  it('getter отдаёт namespace модуля с `load`, `middleware` и `prerender`', async () => {
    const middleware = async () => undefined;
    const load = defineLoader(async () => ({ n: 1 }));
    const prerender = () => ['a'];
    const got = await resolveServerModule(async () => ({ load, middleware, prerender }));
    expect(got.load).toBe(load);
    expect(got.middleware).toBe(middleware);
    expect(got.prerender).toBe(prerender);
  });

  it('модуль только со списком url читается: layout без loader — тоже модуль (8)', async () => {
    const prerender = () => ['a'];
    const got = await resolveServerModule({ prerender });
    expect(got.prerender).toBe(prerender);
    expect(got.load).toBeNull();
  });

  it('`prerender`, который не функция, называется по месту ошибки (8)', async () => {
    const err = await resolveServerModule({ prerender: ['/a'] }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(MoteError);
    expect((err as MoteError).code).toBe('E_PRERENDER_SOURCE');
  });

  it('default-экспорт тоже читается — и функцией, и объектом', async () => {
    const load = defineLoader(async () => ({ n: 1 }));
    // Так пишет страницу та, кто выносит loader в default: `export default defineLoader(...)`.
    const alone = { default: load };
    expect((await resolveServerModule(alone)).load).toBe(load);
    const wrapped = { default: { load } };
    expect((await resolveServerModule(wrapped)).load).toBe(load);
  });

  it('модуль без `load` — страница без данных, а не ошибка', async () => {
    const other = { default: 'что-то другое' };
    expect(await resolveServerModule(other)).toEqual({ load: null, middleware: null, prerender: null });
  });

  it('`load`, который не функция, называется по месту ошибки', async () => {
    const err = await resolveServerModule({ load: 42 }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(MoteError);
    expect((err as MoteError).code).toBe('E_LOAD_SOURCE');
  });
});

describe('runLoader', () => {
  it('данные доходят как есть', async () => {
    const loader = defineLoader(async (ctx) => ({ page: ctx.query.get('page'), slug: ctx.params.slug }));
    expect(await runLoader(loader, context())).toEqual({ data: { page: '2', slug: 'one' }, kind: 'data' });
  });

  it('loader видит запрос, куки и свой уровень', async () => {
    const seen: unknown[] = [];
    const loader = defineLoader(async (ctx) => {
      seen.push([ctx.method, ctx.cookies.get('session'), ctx.headers.get('x-kind'), ctx.route.id, ctx.url]);
      return {};
    });
    await runLoader(loader, context());
    expect(seen[0]).toEqual(['GET', 'abc', 'test', 'page:/blog/:slug', '/blog/one?page=2']);
  });

  it('брошенный Response — ответ, а не ошибка', async () => {
    const loader = defineLoader(async () => {
      throw new Response(null, { status: 404 });
    });
    const got = await runLoader(loader, context());
    expect(got.kind).toBe('respond');
    expect((got as { response: Response }).response.status).toBe(404);
  });

  it('возвращённый Response значит то же самое', async () => {
    const got = await runLoader(
      defineLoader(async () => redirect('/login')),
      context(),
    );
    expect(got.kind).toBe('respond');
    expect((got as { response: Response }).response.headers.get('location')).toBe('/login');
  });

  it('чужой бросок не превращается в ответ', async () => {
    const loader = defineLoader(async () => {
      throw new Error('db down');
    });
    await expect(runLoader(loader, context())).rejects.toThrow('db down');
  });

  it('пустой ответ — страница без данных', async () => {
    expect(
      await runLoader(
        defineLoader(async () => undefined),
        context(),
      ),
    ).toEqual({ data: undefined, kind: 'data' });
  });

  it('строка и класс не становятся props.data', async () => {
    expect(code(() => checkLoadedData('пост', 'page:/x'))).toBe('E_LOAD_RESULT');
    expect(code(() => checkLoadedData(new Date(), 'page:/x'))).toBe('E_LOAD_RESULT');
    expect(code(() => checkLoadedData(new Map(), 'page:/x'))).toBe('E_LOAD_RESULT');
  });

  it('объект и массив — данные, список постов остаётся списком', () => {
    expect(checkLoadedData({ a: 1 }, 'page:/x')).toEqual({ a: 1 });
    expect(checkLoadedData([{ a: 1 }], 'page:/x')).toEqual([{ a: 1 }]);
    expect(checkLoadedData(null, 'page:/x')).toBeUndefined();
  });
});

describe('redirect и isResponse', () => {
  it('redirect — это Response с локацией', () => {
    const at = redirect('/blog', 301);
    expect(at.status).toBe(301);
    expect(at.headers.get('location')).toBe('/blog');
    expect(isResponse(at)).toBe(true);
  });

  it('чужой объект похожей формы ответом не считается', () => {
    expect(isResponse({ status: 200 })).toBe(false);
    expect(isResponse({ arrayBuffer: 1, clone: 1, headers: {}, status: 200 })).toBe(false);
    expect(isResponse('response')).toBe(false);
  });
});
