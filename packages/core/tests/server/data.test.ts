// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { DATA_ELEMENT_ID } from '../../src/renderer/index.js';
import { createRouter } from '../../src/router/index.js';
import { createHandler } from '../../src/server/handler.js';
import { defineLoader } from '../../src/server/load.js';

import type { Members } from '../../src/renderer/index.js';
import type { RouteRecord } from '../../src/router/matcher.js';

/**
 * Данные запроса на клиенте (6): страница, написанная handler'ом, стыкуется с роутером без единого повторного
 * вызова loader'а. Это и есть критерий «данные сериализованы в HTML и читаются на клиенте»: разметка и карта
 * данных идут одним документом, а router подхватывает их сам.
 */
const seen = { rows: 0, title: 0 };

const ROUTES: RouteRecord[] = [
  {
    component: {
      computed: {
        rows: (_s: Members, props: Members) => (props.data as undefined | { rows?: string[] })?.rows ?? [],
      },
      template: '<ol><li m-for="p of rows" m-key="p">{p}</li></ol><p class="count">{rows.length}</p>',
    },
    layout: {
      template: '<div class="site"><h1>{data?.title ?? "без названия"}</h1><div class="hole" m-outlet></div></div>',
    },
    layoutLoader: defineLoader(async () => {
      seen.title += 1;
      return { title: 'Заметки' };
    }),
    loader: defineLoader(async () => {
      seen.rows += 1;
      return { rows: ['Первая', 'Вторая'] };
    }),
    path: '/blog',
  },
  { component: { template: '<p>solo</p>' }, path: '/solo' },
  {
    component: { template: '<p class="slug">{(data?.rows ?? []).join("/")}</p>' },
    loader: defineLoader(async (ctx) => ({ rows: [String(ctx.params.slug)] })),
    path: '/post/[slug]',
  },
];

const handler = createHandler({ routes: ROUTES });

/** Тело документа — ровно то, что попадает в контейнер роутера, вместе с обоими script-элементами. */
const bodyOf = async (url: string): Promise<string> => {
  const doc = await (await handler(buildRequest(`http://site${url}`))).text();
  return doc.slice(doc.indexOf('<body>') + '<body>'.length, doc.lastIndexOf('</body>'));
};

/** Запрос подставляется объектом: undici и happy-dom снимают `Cookie` как запрещённый заголовок fetch (6). */
const buildRequest = (url: string): Request => ({ headers: new Headers(), method: 'GET', url }) as unknown as Request;

/** Текст документа без script-элементов: JSON в `__data__` — не то, что видит читатель. */
const visible = (): string =>
  [...document.body.childNodes]
    .filter((node) => !(node instanceof HTMLElement && node.tagName === 'SCRIPT'))
    .map((node) => node.textContent ?? '')
    .join('');

async function boot(url = '/blog', over: { data?: false | Record<string, unknown>; markup?: boolean } = {}) {
  document.body.innerHTML = over.markup === false ? '' : await bodyOf(url);
  window.history.replaceState(null, '', url);
  const router = createRouter({ routes: ROUTES });
  await router.start({ container: document.body, ...(over.data === false ? { data: false } : { data: over.data }) });
  return { body: document.body, router, text: visible };
}

afterEach(() => {
  document.body.innerHTML = '';
  window.history.replaceState(null, '', '/');
});

// Счётчики нужны на каждый тест: «вызовов не было» и «был ровно один» — разные утверждения.
beforeEach(() => {
  seen.rows = 0;
  seen.title = 0;
});

describe('данные документа на клиенте', () => {
  it('разметка и `__data__` читаются одним стартом', async () => {
    const { body } = await boot();
    expect(body.querySelector(`#${DATA_ELEMENT_ID}`)).not.toBeNull();
    expect(body.textContent).toContain('Заметки');
    expect(body.textContent).toContain('Первая');
  });

  it('ни один loader на клиенте не вызывается второй раз', async () => {
    await boot();
    // По одному вызову на запрос: стыковка с разметкой — это не навигация, и данных она не просит.
    expect(seen.title).toBe(1);
    expect(seen.rows).toBe(1);
  });

  it('данные страницы доходят до её computed, а не только до разметки', async () => {
    const { text } = await boot();
    expect(text()).toContain('Первая');
    expect(document.querySelector('.count')?.textContent).toBe('2');
  });

  it('переход на другую страницу оставляет карту данных в силе', async () => {
    const { router, text } = await boot();
    await router.navigate('/solo');
    expect(text()).not.toContain('Первая');
    expect(text()).toContain('solo');
    await router.navigate('/blog');
    // Router не fetch'ит: rows остались в карте, поэтому страница вернулась без единого вызова loader'а.
    expect(text()).toContain('Первая');
    expect(seen.rows).toBe(1);
  });

  it('тот же уровень с другими params начинает с пустых данных', async () => {
    const { router, text } = await boot('/post/one');
    expect(text()).toContain('one');
    await router.navigate('/post/two');
    // Id уровня один и тот же, а пост другой: прошлые строки под новым адресом показывать нельзя.
    expect(text()).not.toContain('one');
    expect(document.querySelector('.slug')?.textContent).toBe('');
  });

  it('пустая карта данных перекрывает серверную, а не оставляет старые строки', async () => {
    const { router, text } = await boot();
    await router.navigate('/blog', { data: {} });
    // `data` задан — значит он и решает: у уровня страницы ничего нет, и счётчик обязан обнулиться.
    expect(document.querySelector('.count')?.textContent).toBe('0');
    expect(text()).not.toContain('Первая');
    expect(text()).toContain('без названия');
  });

  it('данные из опции start важнее элемента документа', async () => {
    // Клиентский рендер: серверная разметка нарисована по другим строкам, и стыковка с ней — отдельный случай.
    const { text } = await boot('/blog', { data: { 'page:/blog': { rows: ['Из руки'] } }, markup: false });
    expect(text()).toContain('Из руки');
    expect(document.querySelector('.count')?.textContent).toBe('1');
    // Layout не получил ничего: его уровень в карте не назван, и чужие rows к нему не перетекают.
    expect(text()).toContain('без названия');
  });

  it('`data: false` оставляет пустыми те уровни, которые рисуются заново', async () => {
    const { router, text } = await boot('/blog', { data: false });
    // Гидрация берёт значения из `__state__`: документ уже нарисован по ним, и спорить с этим не о чем.
    expect(text()).toContain('Первая');
    await router.navigate('/solo');
    await router.navigate('/blog');
    // Новый уровень строится по карте данных: без неё страница выходит пустой, а не чужой.
    expect(text()).toContain('без названия');
    expect(document.querySelector('.count')?.textContent).toBe('0');
    expect(seen.rows).toBe(1);
  });
});
