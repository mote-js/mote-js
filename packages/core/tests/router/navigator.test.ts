// @vitest-environment happy-dom
/**
 * Данные навигации (8.5): уровень с отметкой `server` не ждёт нового документа, а спрашивает его url. Важно
 * здесь и обратное — отказ вопроса не должен показывать пустую страницу, поэтому у него есть второй путь
 * через `location.assign`.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';

import { encodeLoadData, encodeSnapshot, STATE_ELEMENT_ID } from '../../src/renderer/serialize.js';
import { createRouter, mutate, navigate, readCurrentRouter, renderRoute } from '../../src/router/index.js';

import type { Members } from '../../src/renderer/index.js';
import type { RouteRecord } from '../../src/router/matcher.js';

/** Ответ на вопрос о данных: карта, статус, чужой url или готовая разметка вместо карты. */
type Reply = {
  map?: Record<string, unknown>;
  status?: number;
  text?: string;
  url?: string;
};

const BLOG_INDEX = {
  state: () => ({ posts: ['one', 'two'] }),
  template: '<ol><li m-for="p of posts" m-key="p"><a m-link href="/blog/{p}">{p}</a></li></ol>',
};

const BLOG_LAYOUT = {
  template: '<section class="blog"><h1>Блог</h1><div class="hole" m-outlet></div></section>',
};

/** Страница, чей список целиком приходит от сервера. */
const LIST_PAGE = {
  computed: {
    titles: (_s: Members, props: Members): string[] => (props.data as undefined | { titles?: string[] })?.titles ?? [],
  },
  template: '<ul class="list"><li m-for="t of titles" m-key="t">{t}</li></ul>',
};

const POST_PAGE = {
  computed: {
    titles: (_s: Members, props: Members) => [String((props.params as { slug?: string }).slug), 'архив'],
  },
  state: () => ({ views: 3 }),
  template:
    '<article><h2>{params.slug}</h2><p>{views}</p><ul><li m-for="t of titles" m-key="t">{t}</li></ul></article>',
};

/** Страница поста: `{data?.views}` меняется на том же экземпляре, а `m-link` даёт путь до клика. */
const POST_VIEW = {
  template:
    '<article><h2>{params.slug}</h2><p class="views">{data?.views ?? "нет"}</p><a class="next" m-link href="/blog/two">дальше</a></article>',
};

/**
 * Навигатор (5): diff двух цепочек. Здесь сравниваются не строки разметки, а узлы — тот же объект остался
 * в DOM или нет, — потому что критерий шага сформулирован именно так: layout не перерисовывается, а страница
 * с другими params остаётся на месте.
 */
const ROOT_LAYOUT = {
  state: () => ({ tagline: 'Mote' }),
  template:
    '<div class="site"><header><a m-link href="/">Главная</a><span>{tagline}</span></header><div class="hole" m-outlet></div></div>',
};

const DATA_ROUTES: RouteRecord[] = [
  { component: { template: '<h1>Дом</h1>' }, layout: ROOT_LAYOUT, path: '/' },
  { component: LIST_PAGE, layout: BLOG_LAYOUT, path: '/blog', server: true },
  { component: POST_VIEW, path: '/blog/[slug]', server: true },
  { component: { template: '<p>без данных</p>' }, path: '/plain' },
];

const ROUTES: RouteRecord[] = [
  { component: { template: '<h1>Дом</h1>' }, layout: ROOT_LAYOUT, path: '/' },
  { component: BLOG_INDEX, layout: BLOG_LAYOUT, path: '/blog' },
  { component: POST_PAGE, path: '/blog/[slug]' },
];

const codeOf = async (run: () => Promise<unknown>): Promise<string> => {
  try {
    await run();
  } catch (err) {
    return (err as { code?: string }).code ?? `не MoteError: ${String(err)}`;
  }
  return 'броски не было';
};

/** Узлы дерева одним списком: «до и после» — это сравнение идентичностей, а не строк. */
const nodes = (root: Element): Element[] => [root, ...root.querySelectorAll('*')];

const page = (html = '') => {
  const holder = document.createElement('div');
  holder.innerHTML = html;
  document.body.appendChild(holder);
  return holder;
};

const textNodes = (el: Element): Text[] => [...el.childNodes].filter((n): n is Text => n.nodeType === 3);

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

/** Навигация из серверной разметки — тот путь, которым идёт страница с `mote:routes`. */
async function boot(url = '/blog') {
  const rendered = await renderRoute(url, { routes: ROUTES });
  const container = page(rendered.html);
  const router = createRouter({ routes: ROUTES });
  await router.start({ container, state: rendered.snapshot, url });
  return { container, router };
}

/** Тот же старт, но без разметки: клиентский рендер первой страницы. */
async function bootClient(url: string) {
  const container = page();
  const router = createRouter({ routes: ROUTES });
  await router.start({ container, state: false, url });
  return { container, router };
}

/** Тот же старт, но с картой в `__data__` и отметками в таблице. */
async function bootData(
  url: string,
  data: Record<string, unknown> = {},
  options: { dataUrl?: (url: string) => string; fetch?: boolean } = {},
) {
  const rendered = await renderRoute(url, { data, routes: DATA_ROUTES });
  const container = page(rendered.html);
  const router = createRouter({ routes: DATA_ROUTES, ...options });
  await router.start({ container, data, state: rendered.snapshot, url });
  return { container, router };
}

/** Старт с настоящим документом: рядом с разметкой лежит и `__state__` прибытия (4, 8.5). */
async function bootDocument(url: string, data: Record<string, unknown> = {}) {
  const rendered = await renderRoute(url, { data, routes: DATA_ROUTES });
  const container = page(
    `${rendered.html}<script type="application/json" id="${STATE_ELEMENT_ID}">${encodeSnapshot(rendered.snapshot)}</script>`,
  );
  const router = createRouter({ routes: DATA_ROUTES });
  await router.start({ container, data, state: rendered.snapshot, url });
  return { container, router };
}

/** Клик так, как его делает браузер: левой кнопкой и с возможностью отменить. */
function clickEvent(): Event {
  const event = new window.Event('click', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'button', { value: 0 });
  return event;
}

/** Перехват `location.assign`: до настоящего перехода по делу не доходит ни один тест. */
function spyAssign(): ReturnType<typeof vi.fn> {
  const assign = vi.fn();
  Object.defineProperty(window.location, 'assign', { configurable: true, value: assign, writable: true });
  return assign;
}

/**
 * Подставной `fetch` вместо сервера: `'*'` отвечает на всё остальное, `calls` хранит адреса и инициаторы.
 *
 * Объект ответа собирается руками — клиенту нужны только `ok`, `url` и `text()`, а ручной `Response` и не
 * имеет url-а, что как раз и есть случай «ответил тот же адрес».
 */
function stubFetch(byUrl: Record<string, Reply>): { calls: { init?: RequestInit; url: string }[] } {
  const calls: { init?: RequestInit; url: string }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit): Promise<Response> => {
      calls.push({ init, url });
      const hit = byUrl[url] ?? byUrl['*'] ?? {};
      const status = hit.status ?? 200;
      return {
        ok: status < 400,
        status,
        text: async () => hit.text ?? encodeLoadData(hit.map ?? {}),
        url: hit.url ?? '',
      } as unknown as Response;
    }),
  );
  return { calls };
}

afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  window.history.replaceState(null, '', '/');
});

describe('старт', () => {
  it('пристыковка к серверной разметке не создаёт ни одного узла', async () => {
    const rendered = await renderRoute('/blog', { routes: ROUTES });
    const container = page(rendered.html);
    const before = nodes(container);
    const router = createRouter({ routes: ROUTES });
    await router.start({ container, state: rendered.snapshot, url: '/blog' });
    expect(nodes(container).every((n, i) => n === before[i])).toBe(true);
    expect(nodes(container).length).toBe(before.length);
    expect(router.match?.levels.map((l) => l.id)).toEqual(['layout:/', 'layout:/blog', 'page:/blog']);
  });

  it('без разметки цепочка строится с нуля', async () => {
    const { container, router } = await bootClient('/blog/one');
    expect(container.querySelector('.site')).toBeTruthy();
    expect(container.querySelector('.blog')!.textContent).toContain('Блог');
    expect(container.querySelector('h2')!.textContent).toBe('one');
    await router.navigate('/');
    // Единственный h1 — домашний: layout блога ушёл вместе с уровнем.
    expect(container.querySelectorAll('h1')).toHaveLength(1);
    expect(container.querySelector('h1')!.textContent).toBe('Дом');
  });

  it('navigate до start — E_ROUTER_NOT_STARTED', async () => {
    const router = createRouter({ routes: ROUTES });
    let seen = '';
    try {
      await router.navigate('/blog');
    } catch (err) {
      seen = (err as Members & { code?: string }).code ?? String(err);
    }
    expect(seen).toBe('E_ROUTER_NOT_STARTED');
  });

  it('несовпадение в таблице — false, документ остаётся как был', async () => {
    const { container, router } = await boot();
    const list = container.querySelector('ol')!;
    await expect(router.navigate('/nope')).resolves.toBe(false);
    expect(container.querySelector('ol')).toBe(list);
    expect(router.url).toBe('/blog');
  });
});

describe('точечные обновления', () => {
  it('/blog → /blog/post-1: layout остаётся теми же узлами', async () => {
    const { container, router } = await boot();
    const site = container.querySelector('.site')!;
    const blog = container.querySelector('.blog')!;
    const hole = blog.querySelector('.hole')!;
    const tagline = textNodes(container.querySelector('header span')!)[0]!;
    const list = container.querySelector('ol')!;

    await router.navigate('/blog/post-1');

    expect(container.querySelector('.site')).toBe(site);
    expect(container.querySelector('.blog')).toBe(blog);
    expect(container.querySelector('.hole')).toBe(site.querySelector('.hole'));
    expect(blog.querySelector('.hole')).toBe(hole);
    expect(textNodes(container.querySelector('header span')!)[0]).toBe(tagline);
    // Страница другая — её узлы ушли из документа, но дыра осталась той же.
    expect(container.contains(list)).toBe(false);
    expect(container.querySelector('article')!.textContent).toContain('post-1');
  });

  it('/blog/post-1 → /blog/post-2: узлы страницы на месте, меняется только текст', async () => {
    const { container, router } = await boot('/blog/post-1');
    const article = container.querySelector('article')!;
    const holder = article.parentElement!;
    const slug = textNodes(article.querySelector('h2')!)[0]!;
    const views = textNodes(article.querySelector('p')!)[0]!;
    // Пункты списка под `m-key` живут своей жизнью (2.7), здесь важна остальная оболочка страницы.
    const shell = nodes(article).filter((n) => n.tagName !== 'LI');

    await router.navigate('/blog/post-2');

    expect(container.querySelector('article')).toBe(article);
    expect(article.parentElement).toBe(holder);
    const after = nodes(article).filter((n) => n.tagName !== 'LI');
    expect(after.length).toBe(shell.length);
    expect(after.every((n, i) => n === shell[i])).toBe(true);
    // `{params.slug}` переписан в том же текстовом узле, `{views}` не тронут вовсе.
    expect(slug.data).toBe('post-2');
    expect(views.data).toBe('3');
  });

  it('m-for над params меняет только тот пункт, чей ключ ушёл', async () => {
    const { container, router } = await boot('/blog/post-1');
    const items = () => [...container.querySelectorAll('article li')];
    const before = items();
    await router.navigate('/blog/post-2');
    expect(items().map((li) => li.textContent)).toEqual(['post-2', 'архив']);
    // Ключ — само значение: второй пункт остаётся тем же узлом, первый на месте нового (2.7).
    expect(items()[1]).toBe(before[1]);
    expect(items()[0]).not.toBe(before[0]);
  });

  it('unmount зовётся только там, где уровень правда ушёл', async () => {
    const left: string[] = [];
    const routes: RouteRecord[] = [
      { component: { template: '<h1>Дом</h1>' }, layout: ROOT_LAYOUT, path: '/' },
      { component: { ...BLOG_INDEX, unmount: () => left.push('index') }, layout: BLOG_LAYOUT, path: '/blog' },
      {
        component: { template: '<article><h2>{params.slug}</h2></article>', unmount: () => left.push('post') },
        path: '/blog/[slug]',
      },
    ];
    const rendered = await renderRoute('/blog/post-1', { routes });
    const container = page(rendered.html);
    const router = createRouter({ routes });
    await router.start({ container, state: rendered.snapshot, url: '/blog/post-1' });

    await router.navigate('/blog/post-2');
    expect(left).toEqual([]);

    await router.navigate('/');
    expect(left).toEqual(['post']);
    expect(container.querySelector('article')).toBeNull();
  });

  it('несовпадающий layout пересобирается целиком', async () => {
    const { container, router } = await boot('/blog/post-1');
    const blog = container.querySelector('.blog')!;
    await router.navigate('/');
    expect(container.querySelector('.blog')).not.toBe(blog);
    expect(container.querySelector('.blog')).toBeNull();
    expect(container.querySelector('h1')!.textContent).toBe('Дом');
  });
});

describe('ссылки', () => {
  it('клик по m-link ведёт по таблице и гасит переход браузера', async () => {
    const { container, router } = await boot();
    const link = container.querySelector('a[href="/blog/one"]')!;
    const event = clickEvent();
    link.dispatchEvent(event);
    await tick();
    expect(event.defaultPrevented).toBe(true);
    expect(router.url).toBe('/blog/one');
    expect(container.querySelector('article')!.textContent).toContain('one');
  });

  it('ссылка layout переживает навигацию и ведёт в корень', async () => {
    const { container } = await boot('/blog/post-1');
    const home = container.querySelector('a[href="/"]')!;
    const event = clickEvent();
    home.dispatchEvent(event);
    await tick();
    // Страницы сменились, а узел ссылки — нет: её вешал layout, который не трогали.
    expect(container.querySelector('.blog')).toBeNull();
    expect(container.querySelector('a[href="/"]')).toBe(home);
  });

  it('неизвестный таблице href проходит насквозь', async () => {
    const { container, router } = await boot();
    // Узел, которого не было при монтировании: обработчик висит на тех, что разметка назвала.
    const inside = container.querySelector('a[href="/blog/two"]')!;
    inside.setAttribute('href', '/external');
    const event = clickEvent();
    inside.dispatchEvent(event);
    await tick();
    expect(event.defaultPrevented).toBe(false);
    expect(router.url).toBe('/blog');
  });

  it('относительный href считается от текущего адреса', async () => {
    const { container, router } = await boot();
    await router.navigate('/blog/one');
    // Ссылка layout пережила навигацию; от /blog/one значение `two` даёт /blog/two.
    const link = container.querySelector('a[href="/"]')!;
    link.setAttribute('href', 'two');
    const event = clickEvent();
    link.dispatchEvent(event);
    await tick();
    expect(event.defaultPrevented).toBe(true);
    expect(router.url).toBe('/blog/two');
  });

  it('чужой origin остаётся браузеру, даже если путь есть в таблице', async () => {
    const { container, router } = await boot();
    const link = container.querySelector('a[href="/blog/one"]')!;
    link.setAttribute('href', 'http://elsewhere.test/blog/one');
    const event = clickEvent();
    link.dispatchEvent(event);
    await tick();
    expect(event.defaultPrevented).toBe(false);
    expect(router.url).toBe('/blog');
  });

  it('модифицированный клик остаётся браузеру', async () => {
    const { container, router } = await boot();
    const link = container.querySelector('a[href="/blog/one"]')!;
    const event = clickEvent();
    Object.defineProperty(event, 'metaKey', { value: true });
    link.dispatchEvent(event);
    await tick();
    expect(event.defaultPrevented).toBe(false);
    expect(router.url).toBe('/blog');
  });
});

describe('адресная строка', () => {
  it('start ничего не пишет, навигация добавляет запись', async () => {
    const push = vi.spyOn(window.history, 'pushState');
    const replace = vi.spyOn(window.history, 'replaceState');
    const { router } = await bootClient('/blog');
    expect(push).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();

    await router.navigate('/blog/post-1');
    expect(push).toHaveBeenCalledTimes(1);
    expect(push.mock.calls[0]![2]).toBe('/blog/post-1');
    expect(window.location.pathname).toBe('/blog/post-1');

    await router.navigate('/blog/post-2', { replace: true });
    expect(push).toHaveBeenCalledTimes(1);
    expect(replace).toHaveBeenCalledTimes(1);
    expect(window.location.pathname).toBe('/blog/post-2');
  });

  it('тот же url не пишет в history ничего', async () => {
    const push = vi.spyOn(window.history, 'pushState');
    const replace = vi.spyOn(window.history, 'replaceState');
    const { router } = await boot('/blog/post-1');
    await router.navigate('/blog/post-1');
    expect(push).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
  });

  it('back ведёт документ за кнопкой', async () => {
    const { container, router } = await bootClient('/blog');
    // Серверная страница пришла с адресом: без этой записи назад идти некуда.
    window.history.replaceState(null, '', '/blog');
    const push = vi.spyOn(window.history, 'pushState');
    await router.navigate('/blog/post-1');
    expect(container.querySelector('article')).toBeTruthy();
    window.history.go(-1);
    await tick();
    expect(router.url).toBe('/blog');
    expect(container.querySelector('article')).toBeNull();
    expect(container.querySelector('ol')).toBeTruthy();
    // Навигация кнопкой назад ничего не добавляет в историю.
    expect(push).toHaveBeenCalledTimes(1);
  });

  it('listen: false оставляет popstate браузеру', async () => {
    const container = page();
    const router = createRouter({ listen: false, routes: ROUTES });
    await router.start({ container, state: false, url: '/blog' });
    window.history.replaceState(null, '', '/blog/post-1');
    window.dispatchEvent(new window.Event('popstate'));
    await tick();
    expect(router.url).toBe('/blog');
  });

  it('title следует за маршрутом, start тоже его ставит', async () => {
    const routes: RouteRecord[] = [
      { component: { head: '<title>Главная</title>', template: '<h1>Дом</h1>' }, layout: ROOT_LAYOUT, path: '/' },
      { component: { head: { title: 'Пост' }, template: '<article>{params.slug}</article>' }, path: '/blog/[slug]' },
    ];
    const rendered = await renderRoute('/blog/one', { routes });
    const container = page(rendered.html);
    const router = createRouter({ routes });
    await router.start({ container, state: rendered.snapshot, url: '/blog/one' });
    expect(document.title).toBe('Пост');
    await router.navigate('/');
    expect(document.title).toBe('Главная');
  });
});

describe('прокрутка', () => {
  it('смена пути сбрасывает, смена params — нет', async () => {
    const scrollTo = vi.fn();
    window.scrollTo = scrollTo;
    const { router } = await boot('/blog/post-1');
    expect(scrollTo).not.toHaveBeenCalled();

    await router.navigate('/blog/post-2');
    expect(scrollTo).not.toHaveBeenCalled();

    await router.navigate('/');
    expect(scrollTo).toHaveBeenCalledTimes(1);
    expect(scrollTo.mock.calls[0]).toEqual([0, 0]);
  });

  it('scroll: false не трогает позицию', async () => {
    const scrollTo = vi.fn();
    window.scrollTo = scrollTo;
    const container = page();
    const router = createRouter({ routes: ROUTES, scroll: false });
    await router.start({ container, state: false, url: '/blog' });
    await router.navigate('/');
    await router.navigate('/blog/one');
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('hash на той же странице — прыжок, а не пересборка уровня', async () => {
    const scrollIntoView = vi.spyOn(window.Element.prototype, 'scrollIntoView').mockImplementation(() => undefined);
    const { container, router } = await boot('/blog/post-1');
    const article = container.querySelector('article')!;
    const target = document.createElement('span');
    target.id = 'comments';
    article.appendChild(target);
    await router.navigate('/blog/post-1#comments');
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(container.querySelector('article')).toBe(article);
    expect(router.match?.hash).toBe('#comments');
  });
});

describe('горячая замена (8)', () => {
  /**
   * Таблица в двух версиях: запись та же, компонент другой. Роли уровней не меняются, поэтому путь
   * экземпляра — и ключи снимка вместе с ним — остаются прежними, и значение переживает пересборку.
   */
  const HOT_LAYOUT = {
    state: () => ({ open: 0 }),
    template:
      '<section class="blog"><em class="open">{open}</em><button type="button" class="opener" onclick="{open++}">+</button><div class="hole" m-outlet></div></section>',
  };
  const left = () => ({ gone: [] as string[] });
  const pageView = (heading: string, log: { gone: string[] }) => ({
    state: () => ({ hits: 0 }),
    template: `<article><h2>${heading}</h2><p class="hits">{hits}</p><button type="button" class="add" onclick="{hits++}">+</button></article>`,
    unmount() {
      log.gone.push(heading);
    },
  });
  const hotTable = (component: unknown): RouteRecord[] => [
    { component: { template: '<h1>Дом</h1>' }, layout: ROOT_LAYOUT, path: '/' },
    { component, layout: HOT_LAYOUT, path: '/blog/[slug]' },
  ];

  async function bootHot(component: unknown) {
    const routes = hotTable(component);
    const rendered = await renderRoute('/blog/one', { routes });
    const holder = page(rendered.html);
    const router = createRouter({ routes });
    await router.start({ container: holder, state: rendered.snapshot, url: '/blog/one' });
    return { container: holder, router };
  }

  const click = (container: Element, selector: string) => {
    container.querySelector(selector)!.dispatchEvent(clickEvent());
  };

  it('значения переживают замену, разметка берётся из новой таблицы', async () => {
    const log = left();
    const { container, router } = await bootHot(pageView('старая', log));
    click(container, '.add');
    click(container, '.add');
    click(container, '.opener');
    expect(container.querySelector('.hits')!.textContent).toBe('2');
    expect(container.querySelector('.open')!.textContent).toBe('1');
    const article = container.querySelector('article')!;

    await expect(router.hot({ routes: hotTable(pageView('новая', log)) })).resolves.toBe(true);

    expect(container.querySelector('h2')!.textContent).toBe('новая');
    // И страница, и её layout собраны заново из своих модулей, но с теми же значениями (8).
    expect(container.querySelector('article')).not.toBe(article);
    expect(container.querySelector('.hits')!.textContent).toBe('2');
    expect(container.querySelector('.open')!.textContent).toBe('1');
    expect(log.gone).toEqual(['старая']);
  });

  it('адрес не меняется, прокрутка остаётся на месте', async () => {
    const push = vi.spyOn(window.history, 'pushState');
    const replace = vi.spyOn(window.history, 'replaceState');
    const scrollTo = vi.fn();
    window.scrollTo = scrollTo;
    const { container, router } = await bootHot(pageView('старая', left()));
    push.mockClear();
    replace.mockClear();

    await expect(router.hot()).resolves.toBe(true);

    // Тот же url — не навигация: записи в истории не должно быть ни одной (5, 8).
    expect(push).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
    expect(scrollTo).not.toHaveBeenCalled();
    expect(router.url).toBe('/blog/one');
    expect(container.querySelector('h2')!.textContent).toBe('старая');
  });

  it('старый экземпляр не пишет в документ после замены', async () => {
    const { container, router } = await bootHot(pageView('старая', left()));
    click(container, '.add');
    const oldButton = container.querySelector('.add')!;
    const oldText = container.querySelector('.hits')!;

    await router.hot({ routes: hotTable(pageView('новая', left())) });
    const freshText = container.querySelector('.hits')!;
    oldButton.dispatchEvent(clickEvent());

    expect(container.contains(oldButton)).toBe(false);
    expect(oldText.textContent).toBe('1');
    expect(freshText.textContent).toBe('1');
  });

  it('state: false — рестарт с нуля, а не перенос значений', async () => {
    const { container, router } = await bootHot(pageView('старая', left()));
    click(container, '.add');
    click(container, '.opener');

    await expect(router.hot({ routes: hotTable(pageView('новая', left())), state: false })).resolves.toBe(true);

    expect(container.querySelector('h2')!.textContent).toBe('новая');
    expect(container.querySelector('.hits')!.textContent).toBe('0');
    expect(container.querySelector('.open')!.textContent).toBe('0');
  });

  it('до start подменять нечего', async () => {
    const router = createRouter({ routes: hotTable(pageView('старая', left())) });
    await expect(router.hot()).resolves.toBe(false);
  });

  it('таблица без текущего url оставляет страницу на месте', async () => {
    const { container, router } = await bootHot(pageView('старая', left()));
    const article = container.querySelector('article')!;
    // Страницу удалили, стоя на ней: пустой документ вместо неё — худший из ответов (8).
    await expect(router.hot({ routes: [{ component: { template: '<h1>Дом</h1>' }, path: '/' }] })).resolves.toBe(false);
    expect(container.querySelector('article')).toBe(article);
    expect(router.url).toBe('/blog/one');
    expect(router.match?.levels.map((l) => l.id)).toEqual(['layout:/', 'layout:/blog/:slug', 'page:/blog/:slug']);
  });
});

describe('поверхностный api', () => {
  it('navigate и readCurrentRouter достаются последнему роутеру', async () => {
    const { container, router } = await boot();
    expect(readCurrentRouter()).toBe(router);
    await navigate('/blog/two');
    expect(container.querySelector('article')!.textContent).toContain('two');
    router.stop();
    expect(readCurrentRouter()).toBeNull();
  });

  it('reload пересобирает цепочку заново', async () => {
    const { container, router } = await boot('/blog/post-1');
    const article = container.querySelector('article')!;
    await router.reload();
    expect(container.querySelector('article')).not.toBe(article);
    expect(container.querySelector('article')!.textContent).toContain('post-1');
  });

  it('stop снимает подписки, узлы остаются на месте', async () => {
    const { container, router } = await boot('/blog/post-1');
    const article = container.querySelector('article')!;
    router.stop();
    expect(container.querySelector('article')).toBe(article);
    window.history.replaceState(null, '', '/');
    window.dispatchEvent(new window.Event('popstate'));
    await tick();
    expect(router.url).toBe('/');
    expect(readCurrentRouter()).toBeNull();
  });
});

describe('данные навигации (8.5)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('навигация спрашивает данные целевого url и остаётся на том же экземпляре', async () => {
    const { calls } = stubFetch({ '/blog/two?mote=data': { map: { 'page:/blog/:slug': { views: 77 } } } });
    const { container, router } = await bootData('/blog/one', { 'page:/blog/:slug': { views: 1 } });
    const article = container.querySelector('article')!;
    expect(container.querySelector('.views')!.textContent).toBe('1');

    await expect(router.navigate('/blog/two')).resolves.toBe(true);

    expect(calls.map((call) => call.url)).toEqual(['/blog/two?mote=data']);
    expect(container.querySelector('article')).toBe(article);
    expect(container.querySelector('.views')!.textContent).toBe('77');
    expect(container.querySelector('h2')!.textContent).toBe('two');
  });

  it('пересобранный уровень не наследует снимок прибыющего документа', async () => {
    // Стыковка читает `__state__` — в нём данные списка под тем же путём экземпляра. Переход на другую
    // страницу обязан показать свои данные, а не те, что сервер записал в разметку при приходе (4, 8.5).
    stubFetch({ '/blog/one?mote=data': { map: { 'page:/blog/:slug': { views: 7 } } } });
    const { container, router } = await bootDocument('/blog', { 'page:/blog': { titles: ['альфа'] } });
    expect(document.getElementById(STATE_ELEMENT_ID)).not.toBeNull();
    expect([...container.querySelectorAll('li')].map((li) => li.textContent)).toEqual(['альфа']);

    await expect(router.navigate('/blog/one')).resolves.toBe(true);

    expect(container.querySelector('.views')!.textContent).toBe('7');
    expect(container.querySelector('.list')).toBeNull();
  });

  it('уровень без отметки ни о чём не спрашивает', async () => {
    const { calls } = stubFetch({});
    const { container, router } = await bootData('/blog/one', { 'page:/blog/:slug': { views: 1 } });

    await expect(router.navigate('/plain')).resolves.toBe(true);

    expect(calls).toEqual([]);
    expect(container.querySelector('article')).toBeNull();
  });

  it('один и тот же уровень спрашивается один раз', async () => {
    const { calls } = stubFetch({
      '/blog/three?mote=data': { map: { 'page:/blog/:slug': { views: 3 } } },
      '/blog/two?mote=data': { map: { 'page:/blog/:slug': { views: 2 } } },
    });
    const { router } = await bootData('/blog/one', { 'page:/blog/:slug': { views: 1 } });
    await router.navigate('/blog/two');
    await router.navigate('/plain');
    await router.navigate('/blog/two');
    expect(calls.map((call) => call.url)).toEqual(['/blog/two?mote=data']);

    await router.navigate('/blog/three');
    expect(calls.map((call) => call.url)).toEqual(['/blog/two?mote=data', '/blog/three?mote=data']);
  });

  it('query меняет ответ, хотя params остались прежними', async () => {
    const { calls } = stubFetch({ '/blog?q=b&mote=data': { map: { 'page:/blog': { titles: ['бета'] } } } });
    const { container, router } = await bootData('/blog', { 'page:/blog': { titles: ['альфа'] } });
    expect([...container.querySelectorAll('li')].map((li) => li.textContent)).toEqual(['альфа']);

    await expect(router.navigate('/blog?q=b')).resolves.toBe(true);

    expect(calls.map((call) => call.url)).toEqual(['/blog?q=b&mote=data']);
    expect([...container.querySelectorAll('li')].map((li) => li.textContent)).toEqual(['бета']);
  });

  it('нет ответа — навигация не клиентская, документ грузится сам', async () => {
    const assign = spyAssign();
    stubFetch({ '*': { status: 404, text: 'Not Found' } });
    const { container, router } = await bootData('/blog/one', { 'page:/blog/:slug': { views: 1 } });

    await expect(router.navigate('/blog/two')).resolves.toBe(false);
    expect(container.querySelector('.views')!.textContent).toBe('1');
    expect(router.url).toBe('/blog/one');

    container.querySelector('a.next')!.dispatchEvent(clickEvent());
    await tick();
    expect(assign).toHaveBeenCalledWith('/blog/two');
  });

  it('back-кнопка без данных тоже грузит документ', async () => {
    const assign = spyAssign();
    stubFetch({ '*': { status: 404, text: 'Not Found' } });
    const { container, router } = await bootData('/blog/one', { 'page:/blog/:slug': { views: 1 } });
    window.history.replaceState(null, '', '/blog/two');

    window.dispatchEvent(new window.Event('popstate'));
    await tick();

    // Адрес ушёл вперёд, а цепочка осталась: без запроса документа читатель смотрел бы на чужую страницу (8.5).
    expect(assign).toHaveBeenCalledWith('/blog/two');
    expect(container.querySelector('.views')!.textContent).toBe('1');
    expect(router.url).toBe('/blog/one');
  });

  it('разметка вместо карты — тот же путь, а не пустая страница', async () => {
    const assign = spyAssign();
    // Статический хост не знает про флаг и отдаёт документ на любой url.
    stubFetch({ '*': { text: '<!doctype html><h1>Дом</h1>' } });
    const { container, router } = await bootData('/blog/one', { 'page:/blog/:slug': { views: 1 } });

    await expect(router.navigate('/blog/two')).resolves.toBe(false);
    expect(container.querySelector('.views')!.textContent).toBe('1');
    // `router.navigate` отвечает честным `false`: пустую страницу хост не показывает, но и сам документ
    // за неё грузит тот, кто навигацию затеял, — здесь это `m-link` из предыдущего теста (8.5).
    expect(assign).not.toHaveBeenCalled();
  });

  it('редирект ответа разворачивается заменой записи', async () => {
    const push = vi.spyOn(window.history, 'pushState');
    const replace = vi.spyOn(window.history, 'replaceState');
    stubFetch({
      // `fetch` разворачивает редирект сам и приходит уже на документ: отметки на финальном url нет.
      '/blog/three?mote=data': { text: '<h1>Дом</h1>', url: 'http://localhost/blog/two' },
      '/blog/two?mote=data': { map: { 'page:/blog/:slug': { views: 8 } } },
    });
    const { container, router } = await bootData('/blog/one', { 'page:/blog/:slug': { views: 1 } });

    await expect(router.navigate('/blog/three')).resolves.toBe(true);

    expect(push).not.toHaveBeenCalled();
    expect(replace.mock.calls.at(-1)?.[2]).toBe('/blog/two');
    expect(router.url).toBe('/blog/two');
    expect(container.querySelector('.views')!.textContent).toBe('8');
  });

  it('refresh перечитывает данные, не трогая адресную строку', async () => {
    const push = vi.spyOn(window.history, 'pushState');
    const replace = vi.spyOn(window.history, 'replaceState');
    const { calls } = stubFetch({ '/blog/one?mote=data': { map: { 'page:/blog/:slug': { views: 42 } } } });
    const { container, router } = await bootData('/blog/one', { 'page:/blog/:slug': { views: 1 } });

    await expect(router.refresh()).resolves.toBe(true);

    expect(calls.map((call) => call.url)).toEqual(['/blog/one?mote=data']);
    expect(container.querySelector('.views')!.textContent).toBe('42');
    expect(push).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
    expect(router.url).toBe('/blog/one');
  });

  it('свой dataUrl вместо отметки на том же адресе', async () => {
    const { calls } = stubFetch({ '/api/blog/two': { map: { 'page:/blog/:slug': { views: 5 } } } });
    const { container, router } = await bootData(
      '/blog/one',
      { 'page:/blog/:slug': { views: 1 } },
      { dataUrl: (url) => `/api${url}` },
    );

    await expect(router.navigate('/blog/two')).resolves.toBe(true);

    expect(calls.map((call) => call.url)).toEqual(['/api/blog/two']);
    expect(container.querySelector('.views')!.textContent).toBe('5');
  });

  it('fetch: false — старое поведение, данные не спрашиваются', async () => {
    const { calls } = stubFetch({ '/blog/two?mote=data': { map: { 'page:/blog/:slug': { views: 77 } } } });
    const { container, router } = await bootData('/blog/one', { 'page:/blog/:slug': { views: 1 } }, { fetch: false });

    await expect(router.navigate('/blog/two')).resolves.toBe(true);

    expect(calls).toEqual([]);
    // Данные другого поста не переживают переход: уровень с новыми params начинается пустым (6).
    expect(container.querySelector('.views')!.textContent).toBe('нет');
  });
});

describe('мутация (8.5)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('письмо уходит post-ом на адрес формы и показывает ответ', async () => {
    const { calls } = stubFetch({ '/blog/one?mote=data': { map: { 'page:/blog/:slug': { views: 9 } } } });
    const { container, router } = await bootData('/blog/one', { 'page:/blog/:slug': { views: 1 } });

    await expect(router.mutate({ hidden: null, views: 9 })).resolves.toBe(true);

    const [first] = calls;
    expect(first?.url).toBe('/blog/one?mote=data');
    expect(first?.init?.method).toBe('POST');
    expect(first?.init?.body).toBeInstanceOf(URLSearchParams);
    expect([...(first?.init?.body as URLSearchParams)]).toEqual([['views', '9']]);
    expect(container.querySelector('.views')!.textContent).toBe('9');
  });

  it('FormData уходит как есть, чтобы границу multipart знал браузер', async () => {
    const { calls } = stubFetch({});
    const { router } = await bootData('/blog/one', { 'page:/blog/:slug': { views: 1 } });
    const form = new FormData();
    form.set('title', 'борщ');

    await expect(router.mutate(form, { navigate: false, url: '/blog/one' })).resolves.toBe(true);

    expect(calls[0]?.init?.body).toBe(form);
  });

  it('письмо, ушедшее на другой url, ведёт за собой без новой записи', async () => {
    const push = vi.spyOn(window.history, 'pushState');
    stubFetch({
      '/blog/one?mote=data': { text: '<h1>Документ</h1>', url: 'http://localhost/blog/two' },
      '/blog/two?mote=data': { map: { 'page:/blog/:slug': { views: 3 } } },
    });
    const { container, router } = await bootData('/blog/one', { 'page:/blog/:slug': { views: 1 } });

    await expect(router.mutate({ title: 'борщ' })).resolves.toBe(true);

    expect(push).not.toHaveBeenCalled();
    expect(router.url).toBe('/blog/two');
    expect(container.querySelector('h2')!.textContent).toBe('two');
    expect(container.querySelector('.views')!.textContent).toBe('3');
  });

  it('отказ сервера — E_MUTATE_FAILED, страница не меняется', async () => {
    stubFetch({ '*': { status: 500, text: 'нет базы' } });
    const { container, router } = await bootData('/blog/one', { 'page:/blog/:slug': { views: 1 } });

    await expect(codeOf(() => router.mutate({ title: 'борщ' }))).resolves.toBe('E_MUTATE_FAILED');
    expect(container.querySelector('.views')!.textContent).toBe('1');
    expect(router.url).toBe('/blog/one');
  });

  it('ответ документом вместо карты — false, чтобы форму отправил браузер', async () => {
    stubFetch({ '*': { text: '<!doctype html><h1>Дом</h1>' } });
    const { container, router } = await bootData('/blog/one', { 'page:/blog/:slug': { views: 1 } });

    await expect(router.mutate({ title: 'борщ' })).resolves.toBe(false);
    expect(container.querySelector('.views')!.textContent).toBe('1');
  });

  it('navigate: false берёт данные, но ничего не рисует', async () => {
    const { calls } = stubFetch({ '/blog?mote=data': { map: { 'page:/blog': { titles: ['новое'] } } } });
    const { container, router } = await bootData('/blog/one', {
      'page:/blog': { titles: ['старое'] },
      'page:/blog/:slug': { views: 1 },
    });

    await expect(router.mutate({ title: 'борщ' }, { navigate: false, url: '/blog' })).resolves.toBe(true);
    expect(container.querySelector('.views')!.textContent).toBe('1');
    expect(calls.map((call) => call.url)).toEqual(['/blog?mote=data']);

    // Ответ уже в картах, поэтому переход к нему ничего не спрашивает, а запись другого уровня уцелела (8.5).
    await expect(router.navigate('/blog')).resolves.toBe(true);
    expect(calls).toHaveLength(1);
    expect([...container.querySelectorAll('li')].map((li) => li.textContent)).toEqual(['новое']);

    await expect(router.navigate('/blog/one')).resolves.toBe(true);
    expect(container.querySelector('.views')!.textContent).toBe('1');
  });

  it('reset доверяет только ответу: остального карта не хранит', async () => {
    const { calls } = stubFetch({
      '/blog?mote=data': { map: { 'page:/blog': { titles: ['новое'] } } },
      '/blog/one?mote=data': { map: { 'page:/blog/:slug': { views: 1 } } },
    });
    const { container, router } = await bootData('/blog/one', {
      'page:/blog': { titles: ['старое'] },
      'page:/blog/:slug': { views: 1 },
    });

    await expect(router.mutate({ title: 'борщ' }, { navigate: false, reset: true, url: '/blog' })).resolves.toBe(true);

    // Уровня в ответе нет — значит, и данных у него нет, и за ними роутер не идёт: удалённая строка не
    // показывается по памяти о прошлом запросе (8.5).
    await expect(router.navigate('/blog/one')).resolves.toBe(true);
    expect(calls.map((call) => call.url)).toEqual(['/blog?mote=data']);
    expect(container.querySelector('.views')!.textContent).toBe('нет');
  });

  it('модульный mutate идёт через текущий роутер, без него — E_ROUTER_NOT_STARTED', async () => {
    stubFetch({ '/blog/one?mote=data': { map: { 'page:/blog/:slug': { views: 6 } } } });
    const { container, router } = await bootData('/blog/one', { 'page:/blog/:slug': { views: 1 } });

    await expect(mutate({ views: 6 })).resolves.toBe(true);
    expect(container.querySelector('.views')!.textContent).toBe('6');

    router.stop();
    expect(readCurrentRouter()).toBeNull();
    let code = 'броски не было';
    try {
      await mutate({});
    } catch (err) {
      code = (err as { code?: string }).code ?? String(err);
    }
    expect(code).toBe('E_ROUTER_NOT_STARTED');
  });
});
