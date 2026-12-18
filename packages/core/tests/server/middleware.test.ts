import { describe, expect, it } from 'vitest';

import { MoteError } from '../../src/err-code/index.js';
import { createCookieJar } from '../../src/server/cookies.js';
import { defineMiddleware, isMiddleware, normalizeMiddleware, runMiddleware } from '../../src/server/middleware.js';

import type { MiddlewareContext } from '../../src/server/middleware.js';

/**
 * Цепочка middleware (6): луковичный порядок и три способа «пропустить запрос». Важнее всего здесь то, что
 * цепочка вызывается ровно один раз: middleware, который позабыл вернуть `next()`, не должен утащить страницу
 * в двойной рендер.
 */
const code = (run: () => unknown): string => {
  try {
    run();
  } catch (err) {
    return err instanceof MoteError ? err.code : `не MoteError: ${String(err)}`;
  }
  return 'броска не было';
};

const context = (over: Partial<MiddlewareContext> = {}): MiddlewareContext => ({
  cookies: createCookieJar('session=abc').cookies,
  headers: new Headers(),
  method: 'GET',
  params: {},
  path: '/admin',
  request: { url: 'http://x/admin' } as Request,
  url: '/admin?x=1',
  ...over,
});

const ok = async (): Promise<Response> => new Response('страница', { status: 200 });

describe('defineMiddleware', () => {
  it('метка есть, но перечислить её нельзя', () => {
    const middleware = defineMiddleware(() => undefined);
    expect(isMiddleware(middleware)).toBe(true);
    expect(Object.keys(middleware)).toEqual([]);
    expect(isMiddleware(() => undefined)).toBe(false);
  });
});

describe('runMiddleware', () => {
  it('порядок — луковичный: сначала наружный, конец в середине', async () => {
    const seen: string[] = [];
    const a = defineMiddleware(async (_ctx, next) => {
      seen.push('a:до');
      const at = await next();
      seen.push('a:после');
      return at;
    });
    const b = defineMiddleware(async (_ctx, next) => {
      seen.push('b:до');
      const at = await next();
      seen.push('b:после');
      return at;
    });
    const out = await runMiddleware([a, b], context(), async () => {
      seen.push('конец');
      return ok();
    });
    expect(seen).toEqual(['a:до', 'b:до', 'конец', 'b:после', 'a:после']);
    expect(await out.text()).toBe('страница');
  });

  it('все три способа пропустить запрос равны', async () => {
    let calls = 0;
    const end = async (): Promise<Response> => {
      calls += 1;
      return ok();
    };
    const returned = defineMiddleware(async (_ctx, next) => next());
    const forgotten = defineMiddleware(async (_ctx, next) => {
      await next();
    });
    const silent = defineMiddleware(async () => undefined);
    for (const middleware of [returned, forgotten, silent]) {
      calls = 0;
      const out = await runMiddleware([middleware], context(), end);
      expect(out.status).toBe(200);
      // Один проход цепочки: `next()` уже отработал, и второй раз страницу никто не рисует.
      expect(calls).toBe(1);
    }
  });

  it('цепочка без middleware отдаёт ответ конца', async () => {
    expect((await runMiddleware([], context(), ok)).status).toBe(200);
  });

  it('ответ middleware останавливает цепочку', async () => {
    let reached = false;
    const guard = defineMiddleware(async (ctx) =>
      ctx.cookies.get('session') ? undefined : new Response(null, { status: 401 }),
    );
    const block = defineMiddleware(async () => {
      reached = true;
      return new Response(null, { status: 403 });
    });
    const out = await runMiddleware([guard, block], context({ cookies: createCookieJar(null).cookies }), ok);
    expect(out.status).toBe(401);
    expect(reached).toBe(false);
  });

  it('брошенный Response — тоже ответ', async () => {
    const guard = defineMiddleware(async () => {
      throw new Response(null, { headers: { location: '/login' }, status: 302 });
    });
    const out = await runMiddleware([guard], context(), ok);
    expect(out.status).toBe(302);
    expect(out.headers.get('location')).toBe('/login');
  });

  it('чужая ошибка проходит наверх, а не превращается в ответ', async () => {
    const broken = defineMiddleware(async () => {
      throw new Error('db down');
    });
    await expect(runMiddleware([broken], context(), ok)).rejects.toThrow('db down');
  });

  it('второй next() одного middleware — ошибка автора, а не второй рендер', async () => {
    const twice = defineMiddleware(async (_ctx, next) => {
      await next();
      await next();
      return undefined;
    });
    const err = await runMiddleware([twice], context(), ok).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(MoteError);
    expect((err as MoteError).code).toBe('E_MIDDLEWARE_NEXT');
  });

  it('строка вместо ответа называется, а не уходит в браузер', async () => {
    const odd = defineMiddleware(async () => 'готово' as unknown as undefined);
    const err = await runMiddleware([odd], context(), ok).catch((e: unknown) => e);
    expect((err as MoteError).code).toBe('E_MIDDLEWARE_RESULT');
  });

  it('middleware получает запрос и куки, а не только next', async () => {
    const seen: unknown[] = [];
    const watch = defineMiddleware(async (ctx, next) => {
      seen.push([ctx.path, ctx.url, ctx.method, ctx.cookies.get('session'), Object.keys(ctx.params)]);
      return next();
    });
    await runMiddleware([watch], context({ params: { slug: 'one' } }), ok);
    expect(seen[0]).toEqual(['/admin', '/admin?x=1', 'GET', 'abc', ['slug']]);
  });
});

describe('normalizeMiddleware', () => {
  it('одна функция, список и ничего становятся списком', () => {
    const one = defineMiddleware(() => undefined);
    expect(normalizeMiddleware(one)).toEqual([one]);
    expect(normalizeMiddleware([one, one])).toHaveLength(2);
    expect(normalizeMiddleware(undefined)).toEqual([]);
    expect(normalizeMiddleware(null)).toEqual([]);
  });

  it('обычная функция без метки — тоже middleware', () => {
    expect(normalizeMiddleware(async () => undefined)).toHaveLength(1);
  });

  it('экспортированный не-функцией `middleware` — ошибка источника', () => {
    expect(code(() => normalizeMiddleware({ any: 'object' } as never))).toBe('E_MIDDLEWARE_SOURCE');
    expect(code(() => normalizeMiddleware([true] as never))).toBe('E_MIDDLEWARE_SOURCE');
  });
});
