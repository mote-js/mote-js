/**
 * Список url для статического экспорта (8).
 *
 * Паттерн `/blog/[slug]` говорит, где живут страницы, но не сколько их: список даёт сам модуль папки. Здесь
 * проверяется обход таблицы — чем заполняется каждый сегмент, что происходит, когда заполнить нечем, и какие
 * ошибки при этом называют маршрут, а не файл сборки.
 */

import { describe, expect, it } from 'vitest';

import { MoteError } from '../../src/err-code/index.js';
import { defineLoader } from '../../src/server/load.js';
import { definePrerender, prerenderUrls } from '../../src/server/prerender.js';

import type { RouteRecord } from '../../src/router/matcher.js';
import type { PrerenderContext } from '../../src/server/prerender.js';

/** Компоненты здесь — заглушки: `prerenderUrls` ничего не рендерит, ему нужны только паттерны и серверные модули. */
const stub = { template: '<i>x</i>' };

const toUrls = async (routes: readonly RouteRecord[]): Promise<readonly string[]> =>
  (await prerenderUrls({ routes })).urls;

describe('статические маршруты', () => {
  it('литеральный путь не просит никакого списка (8)', async () => {
    const routes: RouteRecord[] = [
      { component: stub, path: '/' },
      { component: stub, path: '/about' },
      { component: stub, path: '/blog' },
    ];
    expect(await toUrls(routes)).toEqual(['/', '/about', '/blog']);
  });

  it('маршрут без листа остаётся серверу и называется в skipped (8)', async () => {
    const routes: RouteRecord[] = [
      { component: stub, path: '/' },
      { component: stub, path: '/blog/[slug]' },
    ];
    const plan = await prerenderUrls({ routes });
    expect(plan.urls).toEqual(['/']);
    expect(plan.skipped).toEqual(['/blog/:slug']);
  });

  it('missing: error — сборка падает на маршруте, который нечем заполнить (8)', async () => {
    const err = await prerenderUrls({
      missing: 'error',
      routes: [{ component: stub, file: 'src/pages/blog/[slug]/index.html', path: '/blog/[slug]' }],
    }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(MoteError);
    expect((err as MoteError).code).toBe('E_PRERENDER_PARAM');
    expect((err as MoteError).message).toContain('slug');
  });
});

describe('динамические сегменты из prerender', () => {
  it('список строк заполняет сегменты по порядку (8)', async () => {
    const routes: RouteRecord[] = [{ component: stub, loader: { prerender: () => ['b', 'a'] }, path: '/blog/[slug]' }];
    expect(await toUrls(routes)).toEqual(['/blog/a', '/blog/b']);
  });

  it('два сегмента — одна строка через слэш или объект params (8)', async () => {
    const routes: RouteRecord[] = [
      {
        component: stub,
        loader: { prerender: () => ['2026/one', { params: { slug: 'two', year: 2025 } }] },
        path: '/blog/[year]/[slug]',
      },
    ];
    expect(await toUrls(routes)).toEqual(['/blog/2025/two', '/blog/2026/one']);
  });

  it('url из списка завершает ветку, сколько бы сегментов ниже ни было (8)', async () => {
    const routes: RouteRecord[] = [
      { component: stub, loader: { prerender: () => ['/blog/pinned', 'a'] }, path: '/blog/[slug]' },
    ];
    expect(await toUrls(routes)).toEqual(['/blog/a', '/blog/pinned']);
  });

  it('значение проходит через encodeURIComponent, маршрут остаётся тем же (8)', async () => {
    const routes: RouteRecord[] = [
      { component: stub, loader: { prerender: () => ['hello world'] }, path: '/blog/[slug]' },
    ];
    expect(await toUrls(routes)).toEqual(['/blog/hello%20world']);
  });

  it('список может быть асинхронным и приходит один раз на уровень (8)', async () => {
    let calls = 0;
    const routes: RouteRecord[] = [
      {
        component: stub,
        loader: {
          prerender: definePrerender(async () => {
            calls += 1;
            return ['a'];
          }),
        },
        path: '/blog/[slug]',
      },
    ];
    expect(await toUrls(routes)).toEqual(['/blog/a']);
    expect(calls).toBe(1);
  });
});

describe('цепочка уровней', () => {
  it('лист layout заполняет свой сегмент, лист страницы — свой (8)', async () => {
    const routes: RouteRecord[] = [
      { layout: stub, layoutLoader: { prerender: () => ['a', 'b'] }, path: '/blog/[slug]' },
      {
        component: stub,
        loader: { prerender: ({ params }: PrerenderContext) => [{ params: { id: `${params.slug}-1` } }, 'shared'] },
        path: '/blog/[slug]/notes/[id]',
      },
    ];
    expect(await toUrls(routes)).toEqual([
      '/blog/a',
      '/blog/a/notes/a-1',
      '/blog/a/notes/shared',
      '/blog/b',
      '/blog/b/notes/b-1',
      '/blog/b/notes/shared',
    ]);
  });

  it('вложенный маршрут без своего листа остаётся серверу, лист родителя его не спасает (8)', async () => {
    const routes: RouteRecord[] = [
      { layout: stub, layoutLoader: { prerender: () => ['a'] }, path: '/blog/[slug]' },
      { component: stub, path: '/blog/[slug]/notes/[id]' },
    ];
    const plan = await prerenderUrls({ routes });
    expect(plan.urls).toEqual(['/blog/a']);
    expect(plan.skipped).toEqual(['/blog/:slug/notes/:id']);
  });

  it('родительская страница не уровень для дочерней: списки не смешиваются (8)', async () => {
    const routes: RouteRecord[] = [
      { component: stub, loader: { prerender: () => ['/blog'] }, path: '/blog' },
      { component: stub, path: '/blog/[slug]' },
    ];
    const plan = await prerenderUrls({ routes });
    // Список `/blog` называет только свою страницу; `[slug]` ниже остаётся серверу, потому что его лист — другой файл.
    expect(plan.urls).toEqual(['/blog']);
    expect(plan.skipped).toEqual(['/blog/:slug']);
  });

  it('base — путь уровня с уже связанными значениями, обрезанный на первом пустом (8)', async () => {
    const seen: string[] = [];
    const routes: RouteRecord[] = [
      {
        layout: stub,
        layoutLoader: {
          prerender(ctx: PrerenderContext) {
            seen.push(`${ctx.route.id} ${ctx.base}`);
            return ['a'];
          },
        },
        path: '/blog/[slug]',
      },
      {
        component: stub,
        loader: {
          prerender(ctx: PrerenderContext) {
            seen.push(`${ctx.route.id} ${ctx.base}`);
            return ['1'];
          },
        },
        path: '/blog/[slug]/notes/[id]',
      },
    ];
    await toUrls(routes);
    expect(seen).toEqual([
      'layout:/blog/:slug /blog',
      'layout:/blog/:slug /blog',
      'page:/blog/:slug/notes/:id /blog/a/notes',
    ]);
  });

  it('данные уровня читаются через getter один раз на маршрут (8)', async () => {
    let reads = 0;
    const routes: RouteRecord[] = [
      {
        component: stub,
        loader: () => ({
          prerender() {
            reads += 1;
            return ['a'];
          },
        }),
        path: '/blog/[slug]',
      },
    ];
    expect(await toUrls(routes)).toEqual(['/blog/a']);
    expect(reads).toBe(1);
  });
});

describe('список сверх таблицы', () => {
  it('urls добавляются, слэш на конце и начало без слэша нормализуются (8)', async () => {
    const routes: RouteRecord[] = [
      { component: stub, path: '/' },
      { component: stub, path: '/about' },
      { component: stub, path: '/deep' },
      { component: stub, path: '/search' },
    ];
    const plan = await prerenderUrls({ routes, urls: ['/about/', 'search?q=1'] });
    // Список не заменяет таблицу: `/about/` — тот же `/about`, а `search?q=1` добавляется к нему.
    expect(plan.urls).toEqual(['/', '/about', '/deep', '/search', '/search?q=1']);
    const later = await prerenderUrls({ routes, urls: () => ['/deep'] });
    expect(later.urls).toEqual(['/', '/about', '/deep', '/search']);
  });

  it('не текст в urls — ошибка, а не TypeError из нормализации (8)', async () => {
    const err = await prerenderUrls({
      routes: [{ component: stub, path: '/' }],
      urls: ['/', 42 as never],
    }).catch((e: unknown) => e);
    expect((err as MoteError).code).toBe('E_PRERENDER_RESULT');
  });

  it('список, который можно получить только из данных, читается один раз (8)', async () => {
    let calls = 0;
    const routes: RouteRecord[] = [
      { component: stub, path: '/' },
      { component: stub, path: '/feed' },
    ];
    await prerenderUrls({
      routes,
      async urls() {
        calls += 1;
        return ['/feed'];
      },
    });
    expect(calls).toBe(1);
  });

  it('url, которого таблица не знает, называется по месту сборки (8)', async () => {
    const err = await prerenderUrls({
      routes: [{ component: stub, loader: { prerender: () => ['/nope'] }, path: '/blog/[slug]' }],
    }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(MoteError);
    expect((err as MoteError).code).toBe('E_PRERENDER_URL');
    expect((err as MoteError).message).toContain('/nope');
  });

  it('чужой параметр в item — ошибка, а не сегмент в никуда (8)', async () => {
    const err = await prerenderUrls({
      routes: [{ component: stub, loader: { prerender: () => [{ params: { id: '1' } }] }, path: '/blog/[slug]' }],
    }).catch((e: unknown) => e);
    expect((err as MoteError).code).toBe('E_PRERENDER_PARAM');
    expect((err as MoteError).message).toContain('id');
  });

  it('строка длиннее, чем сегментов осталось, не разрезает маршрут молча (8)', async () => {
    const err = await prerenderUrls({
      routes: [{ component: stub, loader: { prerender: () => ['a/b'] }, path: '/blog/[slug]' }],
    }).catch((e: unknown) => e);
    expect((err as MoteError).code).toBe('E_PRERENDER_PARAM');
  });
});

describe('форма ответа', () => {
  it('не список — E_PRERENDER_RESULT с именем уровня (8)', async () => {
    const err = await prerenderUrls({
      routes: [
        { component: stub, loader: { prerender: () => ({ just: 'an object' }) as never }, path: '/blog/[slug]' },
      ],
    }).catch((e: unknown) => e);
    expect((err as MoteError).code).toBe('E_PRERENDER_RESULT');
    expect((err as MoteError).message).toContain('page:/blog/:slug');
  });

  it('item не строка и не объект — та же ошибка (8)', async () => {
    const err = await prerenderUrls({
      routes: [{ component: stub, loader: { prerender: () => [42 as never] }, path: '/blog/[slug]' }],
    }).catch((e: unknown) => e);
    expect((err as MoteError).code).toBe('E_PRERENDER_RESULT');
  });

  it('пустой item и url с origin — E_PRERENDER на том же уровне (8)', async () => {
    const empty = await prerenderUrls({
      routes: [{ component: stub, loader: { prerender: () => ['  '] }, path: '/blog/[slug]' }],
    }).catch((e: unknown) => e);
    expect((empty as MoteError).code).toBe('E_PRERENDER_RESULT');
    const foreign = await prerenderUrls({
      routes: [{ component: stub, loader: { prerender: () => ['https://elsewhere/blog/a'] }, path: '/blog/[slug]' }],
    }).catch((e: unknown) => e);
    expect((foreign as MoteError).code).toBe('E_PRERENDER_URL');
  });

  it('loader рядом со списком не мешает: модуль читается целиком (6, 8)', async () => {
    const routes: RouteRecord[] = [
      {
        component: stub,
        loader: { load: defineLoader(async ({ params }) => ({ post: params.slug })), prerender: () => ['a', 'b'] },
        path: '/blog/[slug]',
      },
    ];
    expect(await toUrls(routes)).toEqual(['/blog/a', '/blog/b']);
  });
});
