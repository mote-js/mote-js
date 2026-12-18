import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';

import { isMoteError } from '../../src/err-code/index.js';
import { DATA_ELEMENT_ID, STATE_ELEMENT_ID } from '../../src/index.js';
import { defineMiddleware } from '../../src/server/index.js';
import { createDevServer } from '../../src/vite/dev.js';

import type { DevOptions, MoteDev } from '../../src/vite/dev.js';

const AT = 'http://mote.local';

/**
 * Dev-сервер (8): один Vite, наш middleware за его собственным, и документ рисуется тем же `createHandler`,
 * который стоит в production. Отдельно проверяется правило перезагрузки: правка `index.server.ts` и новой
 * страницы видны следующему запросу без перезапуска сервера.
 *
 * Проект пишется на диск под `tests/vite/tmp/dev`: тесту нужен настоящий корень, который обходит плагин, а
 * фикстуры в git не попадают (`tmp/` в `.gitignore` матчит любую глубину). Подпапка своя — иначе параллельный
 * `build.test.ts` своим `afterAll` стирает проекты прямо посреди проверки.
 */
const SRC = fileURLToPath(new URL('../../src', import.meta.url));

/** Псевдонимы вместо `dist`: проверка идёт по исходникам, и dev-сервер должен грузить те же файлы (8). */
const ALIAS = [
  { find: /^@mote-js\/core\/server$/, replacement: path.join(SRC, 'server', 'index.ts') },
  { find: /^@mote-js\/core\/vite$/, replacement: path.join(SRC, 'vite', 'index.ts') },
  { find: /^@mote-js\/core$/, replacement: path.join(SRC, 'index.ts') },
];

const TMP = fileURLToPath(new URL('./tmp/dev', import.meta.url));

const loaderOf = (title: string): string =>
  [
    "import { defineLoader } from '@mote-js/core/server';",
    '',
    `export const load = defineLoader(() => ({ title: '${title}' }));`,
    '',
  ].join('\n');

const opened = new Set<MoteDev>();

const request = (url: string): Request => new Request(`${AT}${url}`);

const rootOf = (name: string): string => path.join(TMP, name);

/** Тот же файл папки, но с middleware, который появится только после правки (8). */
const serverOf = (title: string, guarded: boolean): string =>
  [
    loaderOf(title).trimEnd(),
    guarded
      ? [
          "import { defineMiddleware } from '@mote-js/core/server';",
          '',
          'export const middleware = defineMiddleware(async (view, next) => {',
          "  if (view.path === '/') return new Response('позже добавлен', { status: 403 });",
          '  return next();',
          '});',
        ].join('\n')
      : '',
    '',
  ].join('\n');

const text = async (server: MoteDev, url: string): Promise<string> => await (await server.handle(request(url))).text();

/** Проект целиком: вход, глобальный лист, страница с loader'ом и листом, страница без них. */
function appFiles(title: string = 'первый'): Record<string, string> {
  return {
    // Критичность листа решает имя: настройкой он стал бы инлайниться только в старой конвенции (7.4).
    'src/index.critical.css': 'body { margin: 0; }\n',
    'src/index.ts': [
      "import { createRouter } from '@mote-js/core';",
      "import { routes } from 'mote:routes';",
      '',
      'export const router = createRouter({ routes, container: document.body });',
      'await router.start();',
      '',
    ].join('\n'),
    'src/pages/blog/index.html': '<h1>блог</h1>\n',
    'src/pages/index.css': 'h1 { color: #b63; }\n',
    'src/pages/index.html': '<h1>{data?.title}</h1>\n<a href="/blog" m-link>блог</a>\n',
    'src/pages/index.server.ts': loaderOf(title),
  };
}

/**
 * Ждёт, пока ответ начнёт содержать текст: watcher Vite инвалидирует ssr-граф асинхронно, и запрос,
 * пришедший раньше события файла, отдаёт старый результат.
 */
async function awaitText(server: MoteDev, url: string, needle: string, tries = 60): Promise<string> {
  let last = '';
  for (let i = 0; i < tries; i += 1) {
    try {
      last = await text(server, url);
      if (last.includes(needle)) {
        return last;
      }
    } catch (error) {
      last = String(error);
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`ответ так и не стал содержать «${needle}»: ${last.slice(0, 200)}`);
}

async function dev(
  name: string,
  files: Record<string, string>,
  options: Omit<DevOptions, 'root'> = {},
): Promise<MoteDev> {
  const server = await createDevServer({
    config: { logLevel: 'silent', resolve: { alias: ALIAS } },
    // Проверка типов поднимает Language Service на каждый шаблон: здесь она проверяется тестами плагина.
    plugin: { typecheck: false },
    root: project(name, files),
    ...options,
  });
  opened.add(server);
  return server;
}

function project(name: string, files: Record<string, string>): string {
  const root = rootOf(name);
  rmSync(root, { force: true, recursive: true });
  for (const [file, text] of Object.entries(files)) {
    write(root, file, text);
  }
  return root;
}

function write(root: string, file: string, text: string): void {
  const at = path.join(root, file);
  mkdirSync(path.dirname(at), { recursive: true });
  writeFileSync(at, text, 'utf8');
}

afterAll(async () => {
  for (const server of opened) {
    await server.close();
  }
  opened.clear();
  rmSync(TMP, { force: true, recursive: true });
});

describe('документ dev-сервера', () => {
  it("url из таблицы отвечает страницей с loader'ом и разметкой входа", async () => {
    const server = await dev('документ', appFiles());
    const answer = await server.handle(request('/'));
    const doc = await answer.text();
    // Вторым аргументом — тело ответа: 500 без стека ничего не объясняет (8).
    expect(answer.status, doc).toBe(200);
    expect(answer.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(doc.startsWith('<!doctype html>')).toBe(true);
    expect(doc).toContain('первый</h1>');
    const scope = /<h1[^>]*data-m-([0-9a-z]{6})/.exec(doc)?.[1];
    expect(scope).toBeTruthy();
    // `m-link` — директива, и в разметку она не пишется (2.7): узел остаётся обычной ссылкой, а слушатель
    // навешивается при гидрации. Маркер папки вставлен в начало тега, поэтому атрибуты читаются отдельно.
    const link = /<a\b[^>]*>блог<\/a>/.exec(doc)?.[0];
    expect(link).toBeTruthy();
    expect(link).toContain('href="/blog"');
    expect(link).toContain(`data-m-${scope}`);
    expect(doc).not.toContain('m-link');
    expect(doc).toContain(`id="${STATE_ELEMENT_ID}"`);
    expect(doc).toContain(`id="${DATA_ELEMENT_ID}"`);
    await server.close();
  });

  it('клиентский вход и HMR-клиент вписаны в документ', async () => {
    const server = await dev('вход', appFiles());
    const doc = await text(server, '/');
    const client = doc.indexOf('<script type="module" src="/@vite/client"></script>');
    expect(client).toBeGreaterThan(-1);
    expect(doc).toContain('<script type="module" src="/src/index.ts"></script>');
    // Скрипты `<head>` раньше входа из `<body>`: сокет должен открыться до гидрации (8).
    expect(client).toBeLessThan(doc.indexOf('src="/src/index.ts"'));
    await server.close();
  });

  it('лист модуля инлайнится со своим маркером, критический лист — без него (7.1, 7.4)', async () => {
    const server = await dev('листы', appFiles());
    const doc = await text(server, '/');
    const scope = /<h1[^>]*data-m-([0-9a-z]{6})/.exec(doc)?.[1];
    expect(scope).toBeTruthy();
    expect(doc).toContain(`<style>h1[data-m-${scope}] { color: #b63; }`);
    // Лист инлайнится как написан, то есть со своим переводом строки в конце (7.4).
    expect(doc).toContain('<style>body { margin: 0; }');
    expect(doc.indexOf('<style>body')).toBeLessThan(doc.indexOf(`<style>h1[data-m-${scope}]`));
    await server.close();
  });

  it("страница без loader'а рисуется, и второй запрос остаётся в том же сервере", async () => {
    const server = await dev('без-loader', appFiles());
    expect(await text(server, '/blog')).toContain('блог</h1>');
    expect(await text(server, '/blog')).toContain('блог</h1>');
    await server.close();
  });

  it('папка [slug] находится и под своим именем, и в написании браузера (4, 8)', async () => {
    const files = {
      ...appFiles(),
      'src/pages/blog/[slug]/index.html': '<h1>{data?.title}</h1>\n',
      'src/pages/blog/[slug]/index.server.ts': loaderOf('запись'),
    };
    const server = await dev('динамическая-папка', files);
    expect(await text(server, '/blog/один')).toContain('запись</h1>');
    // Скобки — не символы url: `encodeURI` превращает их в проценты, и под таким именем файла нет (8).
    const asked = await server.server.transformRequest('/src/pages/blog/%5Bslug%5D/index.html?import');
    expect(asked?.code).toContain('h1');
    const mod = await server.server.ssrLoadModule('/src/pages/blog/%5Bslug%5D/index.server.ts');
    expect(Object.keys(mod)).toContain('load');
    await server.close();
  });

  it('url, которого нет в таблице, — 404, а не стек', async () => {
    const server = await dev('сорокчетире', appFiles());
    const answer = await server.handle(request('/нет'));
    expect(answer.status).toBe(404);
    expect(await answer.text()).toBe('Not Found');
    await server.close();
  });

  it('middleware из опций идёт раньше таблицы (6)', async () => {
    const server = await dev('middleware', appFiles(), {
      middleware: defineMiddleware(async (view) => {
        if (view.path !== '/blog') {
          return undefined;
        }
        return new Response('гостям нельзя', { status: 401 });
      }),
    });
    expect(await text(server, '/')).toContain('первый');
    const answer = await server.handle(request('/blog'));
    expect(answer.status).toBe(401);
    expect(await answer.text()).toBe('гостям нельзя');
    await server.close();
  });

  it('styles: false оставляет head без листов, entry: false — без скрипта входа', async () => {
    const files = appFiles();
    delete files['src/index.ts'];
    const server = await dev('голый', files, { entry: false, styles: false });
    const doc = await text(server, '/');
    expect(doc).not.toContain('<style>');
    expect(doc).not.toContain('/src/index.ts');
    expect(doc).toContain('первый</h1>');
    await server.close();
  });

  it('компонент из src/components регистрируется самой папкой (1.8)', async () => {
    const files = {
      ...appFiles(),
      'src/components/my-card/index.client.ts': [
        "import { defineComponent } from '@mote-js/core';",
        '',
        "export default defineComponent({ state: () => ({ label: 'карточка' }) });",
        '',
      ].join('\n'),
      'src/components/my-card/index.html': '<section class="card"><slot></slot></section>\n',
      'src/pages/index.html': '<h1>{data?.title}</h1>\n<my-card>внутри</my-card><my-widget>чужой тег</my-widget>\n',
    };
    const server = await dev('компонент-папки', files);
    const doc = await text(server, '/');
    expect(doc).toMatch(/<section [^>]*class="card"[^>]*>внутри<\/section>/);
    // Дефисный тег, которого в папках нет, — custom element: он доезжает до браузера как написан (1.8).
    expect(doc).toMatch(/<my-widget [^>]*>чужой тег<\/my-widget>/);
    await server.close();
  });
});

describe('перезагрузка на стороне сервера', () => {
  it('правка index.server.ts видна следующему запросу без перезапуска Vite', async () => {
    const root = rootOf('loader');
    const server = await dev('loader', appFiles());
    expect(await text(server, '/')).toContain('первый</h1>');
    write(root, 'src/pages/index.server.ts', loaderOf('второй'));
    expect(await awaitText(server, '/', 'второй</h1>')).toContain('второй</h1>');
    await server.close();
  });

  it('middleware, добавленный в index.server.ts, начинает отвечать без перезапуска', async () => {
    const root = rootOf('серверный-middleware');
    const files = appFiles();
    // Файл переписывается целиком, поэтому loader остаётся: без него страница потеряла бы `data?.title`.
    files['src/pages/index.server.ts'] = serverOf('первый', false);
    const server = await dev('серверный-middleware', files);
    expect((await server.handle(request('/'))).status).toBe(200);
    write(root, 'src/pages/index.server.ts', serverOf('первый', true));
    for (let i = 0; i < 60; i += 1) {
      const answer = await server.handle(request('/'));
      if (answer.status === 403) {
        expect(await answer.text()).toBe('позже добавлен');
        await server.close();
        return;
      }
      await answer.text();
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    await server.close();
    throw new Error('middleware из index.server.ts так и не начал отвечать');
  });

  it('новая страница попадает в таблицу без перезапуска', async () => {
    const root = rootOf('новая-страница');
    const server = await dev('новая-страница', appFiles());
    expect((await server.handle(request('/о-нас'))).status).toBe(404);
    write(root, 'src/pages/about/index.html', '<h1>о нас</h1>\n');
    expect(await awaitText(server, '/about', 'о нас</h1>')).toContain('о нас</h1>');
    await server.close();
  });
});

describe('место в стеке Vite', () => {
  it('модули остаются у Vite, страницы — у таблицы', async () => {
    const server = await dev('сокет', appFiles(), { port: 0 });
    const url = await server.listen();
    const page = await fetch(`${url}/`);
    expect(page.headers.get('content-type')).toContain('text/html');
    expect(await page.text()).toContain('первый</h1>');

    const entry = await fetch(`${url}/src/index.ts`);
    expect(entry.status).toBe(200);
    expect(entry.headers.get('content-type')).toContain('javascript');
    expect(await entry.text()).toContain('createRouter');

    const sheet = await fetch(`${url}/src/pages/index.css`);
    expect(sheet.status).toBe(200);
    // В dev лист отдаётся модулем, который его внедряет, — текстом css браузер в dev не кормят (8).
    expect(sheet.headers.get('content-type')).toContain('javascript');
    // Тот же transform, что и в инлайновом критическом CSS: маркер папки стоит на селекторе (7.1).
    expect(await sheet.text()).toMatch(/\[data-m-[0-9a-z]{6}\]/);

    const client = await fetch(`${url}/@vite/client`);
    expect(client.status).toBe(200);
    await server.close();
  });
});

describe('граница HMR (8)', () => {
  /**
   * Браузер здесь — websocket с подпротоколом `vite-hmr` и те же fetch'ы, что делает страница. Сообщение
   * сервера и содержимое пересобранной таблицы проверяются вместе: смысл границы в паре, сервер обязан
   * назвать таблицу, а таблица по возвращении — импортировать страницу заново, с меткой времени.
   */
  const TABLE = '/@id/__x00__mote:routes';
  type Message = {
    data?: { file?: string };
    event?: string;
    type?: string;
    updates?: { acceptedPath?: string; path?: string; type?: string }[];
  };

  /** Поднимает сервер на свободном порту и прогоняет по графу то, что тянет документ. */
  async function browser(name: string): Promise<{ at: string; events: Message[]; shut: () => Promise<void> }> {
    const server = await dev(name, appFiles(), { port: 0 });
    const at = await server.listen();
    const socket = new WebSocket(at.replace(/^http/, 'ws'), 'vite-hmr');
    const events: Message[] = [];
    socket.addEventListener('message', (event) => events.push(JSON.parse(String(event.data)) as Message));
    await Promise.race([
      new Promise((resolve) => {
        socket.addEventListener('open', () => {
          resolve(true);
        });
      }),
      new Promise((resolve) =>
        setTimeout(() => {
          resolve(false);
        }, 5000),
      ),
    ]);
    await fetch(`${at}/`);
    await fetch(`${at}/src/index.ts`);
    await fetch(`${at}${TABLE}`);
    await fetch(`${at}/src/pages/index.html?import`);
    return {
      at,
      events,
      async shut() {
        socket.close();
        await server.close();
      },
    };
  }

  async function until(events: Message[], pick: (message: Message) => boolean, tries = 80): Promise<Message> {
    for (let i = 0; i < tries; i += 1) {
      const hit = events.find(pick);
      if (hit) {
        return hit;
      }
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw new Error(`сокет так ничего и не принёс: ${JSON.stringify(events).slice(0, 200)}`);
  }

  it('правка страницы приходит таблицей, а страница в ней — уже другая', async () => {
    const root = rootOf('hmr-граница');
    const { at, events, shut } = await browser('hmr-граница');
    const before = await (await fetch(`${at}/src/pages/index.html?import`)).text();
    expect(before).not.toContain('правка');

    write(root, 'src/pages/index.html', '<h1>{data?.title}</h1>\n<p>правка</p>\n');
    const message = await until(events, (m) => m.type !== 'connected');
    // Перезагрузки документа нет: границу держит сама таблица, и ей же приходит обновление (8).
    expect(message.type, JSON.stringify(message)).toBe('update');
    expect(message.updates?.[0]?.path).toBe('\0mote:routes');
    expect(message.updates?.[0]?.acceptedPath).toBe('\0mote:routes');

    const rebuilt = await (await fetch(`${at}${TABLE}?t=${Date.now()}`)).text();
    const spec = /import\(["'](\/src\/pages\/index\.html\?import[^"']*)["']\)/.exec(rebuilt)?.[1] ?? '';
    expect(rebuilt).toContain('hotRoutes(routes)');
    // Без метки времени в спецификаторе браузер взял бы разметку из своего кеша (8).
    expect(spec).toContain('&t=');
    expect(await (await fetch(`${at}${spec}`)).text()).toContain('правка');
    await shut();
  });

  it('правка index.server.ts — отдельное сообщение, а не молчание', async () => {
    const root = rootOf('hmr-сервер');
    const { events, shut } = await browser('hmr-сервер');
    write(root, 'src/pages/index.server.ts', loaderOf('второй'));
    // Серверного модуля в графе браузера нет, поэтому перезагрузке документа остаётся только наш собственный сигнал (6, 8).
    const message = await until(events, (m) => m.event === 'mote:reload');
    expect(message.type).toBe('custom');
    expect(message.data?.file).toBe('src/pages/index.server.ts');
    await shut();
  });
});

describe('проверки при старте', () => {
  it('проекта без входа не бывает: E_ENTRY_MISSING называет файл', async () => {
    let code = 'нет броска';
    try {
      const server = await createDevServer({ root: project('пусто', { 'src/pages/index.html': '<h1>есть</h1>' }) });
      await server.close();
    } catch (error) {
      code = isMoteError(error) ? error.code : `не MoteError: ${String(error)}`;
      if (isMoteError(error)) {
        expect(error.details?.path).toBe('src/index.ts');
      }
    }
    expect(code).toBe('E_ENTRY_MISSING');
  });
});
