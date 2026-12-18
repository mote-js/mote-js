import { describe, expect, it } from 'vitest';

import { MoteError } from '../../src/err-code/index.js';
import { STATE_ELEMENT_ID } from '../../src/renderer/index.js';
import { compileRoutes } from '../../src/router/matcher.js';
import { renderDocument, renderRoute } from '../../src/router/server.js';

import type { Members } from '../../src/renderer/index.js';
import type { RouteRecord } from '../../src/router/matcher.js';

/**
 * Серверный рендер маршрута (5): url → документ. Здесь важны две вещи — цепочка рисуется одним проходом
 * (значит snapshot собирается со всех уровней, а не только с корня) и якоря outlet такие же, какие позже
 * построит клиент.
 */
const ROUTES: RouteRecord[] = [
  {
    component: { head: '<title>Главная</title>', template: '<h1>home</h1>' },
    layout: {
      state: () => ({ site: 'Mote' }),
      template: '<div class="site"><header>{site}</header><div class="page" m-outlet></div></div>',
    },
    path: '/',
  },
  {
    component: {
      state: () => ({ posts: ['one', 'two'] }),
      template: '<h2>Список</h2><ul m-for="p of posts" m-key="p"><li>{p}</li></ul>',
    },
    layout: { template: '<nav>Блог</nav><!-- служебная --><section m-outlet></section>' },
    path: '/blog',
  },
  {
    component: {
      head: (props: Members) => ({ description: 'описание', title: `Пост ${slugOf(props)}` }),
      state: () => ({ views: 7 }),
      template: '<article><h2>{params.slug}</h2><p>{views}</p></article>',
    },
    // Layout здесь нет: по конвенции уровень приходит из префикса `/blog`, а не повторяется в каждой записи (4).
    path: '/blog/[slug]',
  },
];

const table = compileRoutes(ROUTES);

/** Разметка без гидрационных якорей: сверяем смысл, а не сервисные метки (4). */
const bare = (html: string) => html.replaceAll(/<!--[^>]*-->/g, '').replaceAll(/ data-m-h="[^"]*"/g, '');

/** Пропсы уровня для renderer — `Members`, то есть unknown по полям: сужение здесь дело теста (5). */
const slugOf = (props: Members): string => (props.params as { slug?: string }).slug ?? '';

describe('renderRoute', () => {
  it('layout обнимает страницу одним проходом', async () => {
    const page = await renderRoute('/blog', { routes: ROUTES });
    expect(page.status).toBe(200);
    const markup = bare(page.html);
    expect(markup).toContain('<nav>Блог</nav>');
    expect(markup).toContain('<h2>Список</h2>');
    expect(markup.indexOf('<nav>')).toBeLessThan(markup.indexOf('<h2>'));
  });

  it('snapshot собирает со всех уровней цепочки, а не только с корня', async () => {
    const page = await renderRoute('/blog', { routes: ROUTES });
    const ids = page.snapshot.map((entry) => entry.id);
    // `posts` принадлежит странице, `site` — layout: оба нужны клиенту, чтобы пристыковаться без перерисовки.
    expect(ids.some((id) => id.endsWith('|posts'))).toBe(true);
    expect(page.state).toContain('posts');
  });

  it('путь состояния вложенного уровня растёт от якоря своего outlet', async () => {
    const page = await renderRoute('/blog', { routes: ROUTES });
    const entry = page.snapshot.find((e) => e.id.endsWith('|posts'));
    const prefix = entry?.id.split('|')[0] ?? '';
    // Якорь outlet — это путь дочернего инстанса, поэтому корень страницы сидит прямо под ним (2.13).
    const host = page.html.match(/<div data-m-h="(s\d+)" class="page">/)?.[1];
    expect(host).toBeTruthy();
    expect(prefix.startsWith(`${host}.`)).toBe(true);
    expect(page.html).toContain(`data-m-h="${prefix}"`);
  });

  it('обёртка сайта обнимает layout и страницу снаружи', async () => {
    // Три wrapper-а одной цепочки рисуются одним проходом, и порядок их строго внешний → внутренний (4).
    const page = await renderRoute('/blog', {
      routes: [
        {
          layout: { template: '<header m-outlet></header>' },
          path: '/',
          shell: {
            state: () => ({ site: 'Mote' }),
            template: '<div class="shell"><b>{site}</b><div class="slot" m-outlet></div></div>',
          },
        },
        { component: { template: '<h2>Список</h2>' }, path: '/blog' },
      ],
    });
    const markup = bare(page.html);
    expect(markup.indexOf('<div class="shell">')).toBeLessThan(markup.indexOf('<header'));
    expect(markup.indexOf('<header')).toBeLessThan(markup.indexOf('<h2>'));
    // Данные обёртки едут в snapshot наравне с данными страницы: иначе клиент перерисует шапку (5).
    expect(page.state).toContain('site');
    expect(page.match?.levels[0]?.id).toBe('shell:/');
  });

  it('props из опций доходят до каждого уровня', async () => {
    const page = await renderRoute('/blog', {
      props: { site: 'Mote' },
      routes: [{ component: { template: '<p>{site}</p>' }, path: '/blog' }],
    });
    expect(bare(page.html)).toContain('<p>Mote</p>');
  });

  it('head достаётся от страницы, а не от layout', async () => {
    const page = await renderRoute('/blog/one', { routes: ROUTES });
    expect(page.head.title).toBe('Пост one');
    expect(page.head.html).toContain('content="описание"');
  });

  it('несовпадение — бросок, пока strict не выключен', async () => {
    let seen = '';
    try {
      await renderRoute('/nope', { routes: ROUTES });
    } catch (err) {
      seen = err instanceof MoteError ? err.code : String(err);
    }
    expect(seen).toBe('E_ROUTE_NOT_FOUND');
    const soft = await renderRoute('/nope', { routes: ROUTES, strict: false });
    expect(soft.status).toBe(404);
    expect(soft.html).toBe('');
    expect(soft.match).toBeNull();
  });

  it('готовая таблица переиспользуется между запросами', async () => {
    const a = await renderRoute('/blog/one', { routes: ROUTES, table });
    const b = await renderRoute('/blog/two', { routes: ROUTES, table });
    expect(a.match?.levels[0]?.id).toBe(b.match?.levels[0]?.id);
    expect(a.html).not.toBe(b.html);
  });

  it('ленивая запись дожидается до разметки', async () => {
    const lazy = await renderRoute('/x', {
      routes: [{ component: () => Promise.resolve({ default: { template: '<b>lazy</b>' } }), path: '/x' }],
    });
    expect(lazy.html).toContain('<b>lazy</b>');
  });

  it('комментарии автора выключаются, якоря гидрации остаются', async () => {
    const page = await renderRoute('/blog', { comments: false, hydrate: true, routes: ROUTES });
    expect(page.html).not.toContain('служебная');
    // У якорей своя кнопка: без них `mount` не узнает, какой узел чей (4).
    expect(page.html).toContain('<!--mt ');
    expect(page.html).toContain('data-m-h=');
    // Якорь нужен не только тексту: им помечен и корень вложенного уровня.
    expect(page.html).toContain('<section data-m-h=');
  });

  it('без гидрации остаётся только разметка', async () => {
    const page = await renderRoute('/blog/one', { hydrate: false, routes: ROUTES });
    expect(page.html).not.toContain('data-m-h=');
    expect(page.html).not.toContain('<!--mt ');
    expect(page.html).not.toContain('<!--mb ');
    expect(page.html).toContain('<h2>one</h2>');
    expect(page.snapshot.length).toBeGreaterThan(0);
  });

  it('url с query и hash не просит несуществующей записи', async () => {
    const page = await renderRoute('/blog/one?x=1#top', { routes: ROUTES });
    expect(page.status).toBe(200);
    expect(page.match?.hash).toBe('#top');
  });
});

describe('renderDocument', () => {
  it('собирает полный документ с title и элементом состояния', async () => {
    const page = await renderRoute('/blog/one', { routes: ROUTES });
    const doc = renderDocument(page, { bodyAfter: '<script type="module" src="/src/main.ts"></script>', lang: 'ru' });
    expect(doc.startsWith('<!doctype html>')).toBe(true);
    expect(doc).toContain('<html lang="ru">');
    expect(doc).toContain('<title>Пост one</title>');
    expect(doc).toContain('<article>');
    expect(doc).toContain(`<script type="application/json" id="${STATE_ELEMENT_ID}">`);
    expect(doc).toContain('/src/main.ts');
    // Элемент состояния стоит после разметки и до закрывающего body: `mount` ищет его в документе (4).
    expect(doc.indexOf(STATE_ELEMENT_ID)).toBeGreaterThan(doc.indexOf('<article>'));
    expect(doc.indexOf(STATE_ELEMENT_ID)).toBeLessThan(doc.indexOf('</body>'));
  });

  it('title не дублируется: первый в head побеждает', async () => {
    const page = await renderRoute('/blog/one', { routes: ROUTES });
    const doc = renderDocument(page, { head: '<title>Свой</title>' });
    expect(doc.match(/<title>/g)?.length).toBe(1);
    expect(doc).toContain('<title>Пост one</title>');
  });
});
