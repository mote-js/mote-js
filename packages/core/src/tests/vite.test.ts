import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';

import { isMoteError } from '../../src/err-code/index.js';
import { motePlugin } from '../../src/vite/index.js';

import type { MoteError } from '../../src/err-code/index.js';
import type { TemplateInfo } from '../../src/vite/index.js';

/** Хук с одной сигнатурой: в тесте он обычная функция, контекст подставляется вызовом `call`. */
type IdHook = (this: unknown, id: string, importer?: string, hook?: unknown) => null | string;

type IdServer = (this: unknown, server: unknown) => void;

/** Поля, которые `templateError` дописывает ошибке, чтобы их прочитал Vite. */
type PositionedError = MoteError & {
  frame: string;
  id: string;
  loc: { column: number; file: string; line: number };
};

/**
 * Плагин проверяется без Vite: хуки — обычные функции, контекст (`this`) подставляется заглушкой.
 * Именно здесь видна граница формата (1.1): разметка не несёт логики, поэтому плагин читает шаблон
 * и только шаблон — скрипты принадлежат `index.client.ts`, стили `index.css`.
 */
const FIXTURES = fileURLToPath(new URL('../vite/tests/fixtures', import.meta.url));
// Скобки внутри скрипта и стиля — чужой язык: содержимое raw-text тегов не интерполируется.
const PAGE = [
  '<p>Привет, {name}</p>',
  '<script type="module">console.log("hi"); const a = {};</script>',
  '<style>.a{color:red}</style>',
].join('\n');

const PAGE_CTX = {
  filename: path.join(FIXTURES, 'page', 'index.html'),
  path: '/page/index.html',
};

const asPlugin = (options: Parameters<typeof motePlugin>[0] = {}) => {
  const plugin = motePlugin({ root: FIXTURES, ...options });
  const api = plugin.api as {
    mote: {
      compile: (file: string, code: string, keepComments: boolean) => TemplateInfo;
      componentFolders: () => { logic: null | string; tag: string; template: string }[];
      componentsSource: () => string;
      routeEntries: () => { file: string; path: string; shell: null | { template: string } }[];
      routesSource: (variant?: 'client' | 'server') => string;
    };
  };
  return {
    compile: api.mote.compile,
    componentFolders: api.mote.componentFolders,
    componentsSource: api.mote.componentsSource,
    configResolved: plugin.configResolved as unknown as (config: { isProduction: boolean; root: string }) => void,
    configureServer: plugin.configureServer as unknown as IdServer,
    handleHotUpdate: plugin.handleHotUpdate as unknown as (ctx: {
      file: string;
      modules: unknown[];
      read: () => string;
      server: unknown;
      timestamp: number;
    }) => undefined | unknown[],
    load: plugin.load as unknown as IdHook,
    plugin,
    resolveId: plugin.resolveId as unknown as IdHook,
    routeEntries: api.mote.routeEntries,
    routesSource: api.mote.routesSource,
    transform: plugin.transform as unknown as (
      this: unknown,
      code: string,
      id: string,
    ) => null | { code: string; map: null },
    transformIndexHtml: (
      plugin.transformIndexHtml as unknown as {
        handler: (this: unknown, html: string, ctx: { filename?: string; path?: string }) => string;
      }
    ).handler,
    watchChange: plugin.watchChange as unknown as IdHook,
  };
};

const stub = {
  warn() {
    // Предупреждения плагина тест не слушает: им нечего утверждать о том, что здесь проверяется.
  },
};

const thrown = (run: () => unknown): PositionedError => {
  try {
    run();
  } catch (err) {
    if (!isMoteError(err)) {
      throw new Error(`ожидался MoteError, получен ${String(err)}`, { cause: err });
    }
    return err as PositionedError;
  }
  throw new Error('ожидался бросок, а сборка прошла');
};

describe('плагин', () => {
  it('заявляет имя и порядок', () => {
    const { plugin } = asPlugin();
    expect(plugin.name).toBe('mote');
    expect(plugin.enforce).toBe('pre');
  });

  it('отдаёт документ как написан, содержимое скрипта и стиля цело', () => {
    const { transformIndexHtml } = asPlugin();
    const served = transformIndexHtml.call(stub, PAGE, PAGE_CTX);
    expect(served).toBe(PAGE);
  });

  it('импорт .html становится описанием шаблона', () => {
    const { transform } = asPlugin();
    const out = transform.call(stub, PAGE, PAGE_CTX.filename);
    expect(out?.map).toBeNull();
    expect(out?.code).toContain('export const template =');
    const code = out?.code ?? '';
    const descriptor = JSON.parse(code.slice(code.indexOf('{'), code.lastIndexOf('}') + 1) || '{}') as {
      file: string;
      source: string;
    };
    // Описатель логику не переносит: её забирает `index.client.ts` (1.1), шаблон — только разметка (5).
    expect(descriptor).toEqual({ file: 'page/index.html', source: PAGE });
  });

  it('compile отдаёт разобранное дерево и кэшируется по исходнику', () => {
    const { compile } = asPlugin();
    const file = PAGE_CTX.filename;
    const info = compile(file, PAGE, true);
    expect(compile(file, PAGE, true)).toBe(info);
    expect(info.parsed.elements.map((el) => el.tag)).toEqual(['p', 'script', 'style']);
    expect(info.checked).not.toBeNull();
    expect(info.diagnostics).toEqual([]);
  });

  it('серверного маркера у скрипта больше нет', () => {
    // 1.1: серверный скрипт — это index.server.ts страницы, а не атрибут в разметке.
    const { transform } = asPlugin();
    const err = thrown(() => transform.call(stub, '<script server>x</script>', PAGE_CTX.filename));
    expect(err.code).toBe('E_UNKNOWN_ATTRIBUTE');
  });

  it('тип-проверку можно выключить', () => {
    const { compile } = asPlugin({ typecheck: false });
    const file = path.join(FIXTURES, 'recipe', 'index.html');
    const info = compile(file, readFileSync(file, 'utf8'), true);
    expect(info.checked).toBeNull();
    expect(info.diagnostics).toEqual([]);
  });

  it('отданный документ — байты исходника, пока ничего не выброшено', () => {
    const doc = [
      '<!doctype html>',
      '<html lang="ru">',
      '  <head><title>Ё &amp; Т</title></head>',
      '  <body>',
      '    <!-- заметка -->',
      '    <p class="a">текст {x}</p>',
      '    <br>',
      '    <img src="/a.png" alt="&copy;">',
      '  </body>',
      '</html>',
      '',
    ].join('\n');
    expect(asPlugin().transformIndexHtml.call(stub, doc, PAGE_CTX)).toBe(doc);
    const prod = asPlugin();
    prod.configResolved({ isProduction: true, root: FIXTURES });
    // 2.12: в production пропадает комментарий, остальная разметка остаётся как написана.
    expect(prod.transformIndexHtml.call(stub, doc, PAGE_CTX)).toBe(doc.replace('<!-- заметка -->', ''));
  });
});

describe('mote:components', () => {
  /** Реестр читается из fixtures/src/components: папка — тег, а список в конфиге только переопределяет её (1.8). */
  const COMPONENTS = path.join(FIXTURES, 'src', 'components');

  it('папка компонента становится виртуальным модулем', () => {
    const { componentFolders, componentsSource, load, resolveId } = asPlugin();
    expect(componentFolders().map((c) => c.tag)).toEqual(['my-card']);
    expect(resolveId.call(stub, 'mote:components')).toBe('\0mote:components');
    expect(componentsSource()).toContain("import markup0 from '/src/components/my-card/index.html?mote-template';");
    expect(componentsSource()).toContain('registerComponent("my-card", routeComponent(markup0, logic0));');
    expect(load.call(stub, '\0mote:components')).toBe(componentsSource());
  });

  it('таблица импортирует реестр раньше, чем её читают', () => {
    const { routesSource } = asPlugin();
    const client = routesSource();
    // Регистрировать надо до первого элемента: `Component.resolve` не умеет ждать (3).
    expect(client.indexOf("import 'mote:components';")).toBeLessThan(client.indexOf('export const routes'));
    expect(routesSource('server')).toContain("import 'mote:components';");
  });

  it('свои компоненты отменяют скан: реестра нет, таблица его не зовёт', () => {
    const { componentsSource, routesSource } = asPlugin({ components: ['other-card'] });
    // Дублировать то, что автор зарегистрировал сам, — значит спорить с ним за один тег.
    expect(componentsSource()).not.toContain('registerComponent');
    expect(routesSource()).not.toContain('mote:components');
  });

  it('правка под папкой компонентов сбрасывает реестр', () => {
    const plugin = asPlugin();
    let invalidated: unknown[] = [];
    const modules: Record<string, unknown> = { '\0mote:components': { id: '\0mote:components' } };
    const server = {
      moduleGraph: {
        getModuleById: (id: string) => modules[id] ?? null,
        invalidateModule: (m: unknown) => invalidated.push(m),
      },
    };
    plugin.configureServer.call(stub, server);

    plugin.watchChange.call(stub, path.join(COMPONENTS, 'blog-post', 'index.html'));
    expect(invalidated).toHaveLength(1);

    invalidated = [];
    plugin.watchChange.call(stub, path.join(FIXTURES, 'card', 'index.client.ts'));
    expect(invalidated).toEqual([]);
  });
});

describe('mote:routes', () => {
  /** Таблица читается с папок fixtures/src/pages: конвенция проверяется тем же кодом, что и сборка. */
  const PAGES = path.join(FIXTURES, 'src', 'pages');

  it('папки становятся записями', () => {
    const { routeEntries } = asPlugin();
    expect(routeEntries().map((e) => e.path)).toEqual(['/', '/about', '/blog', '/blog/:slug', '/blog/:slug/edit']);
  });

  it('виртуальный модуль резолвится и загружается', () => {
    const { load, resolveId } = asPlugin();
    const id = resolveId.call(stub, 'mote:routes');
    expect(id).toBe('\0mote:routes');
    expect(resolveId.call(stub, './blog/index.html')).toBeNull();
    const source = load.call(stub, id ?? '') ?? '';
    // Каждый роут за динамическим импортом: чужой чанк не попадает в первый бандл страницы (5).
    expect(source).toContain("() => import('/src/pages/blog/%5Bslug%5D/index.html?mote-template')");
    expect(source).toContain("() => import('/src/pages/blog/%5Bslug%5D/index.client.ts')");
    expect(source).toContain('export const routes = [');
    expect(load.call(stub, 'other')).toBeNull();
  });

  it('routes: false не отдаёт модуль', () => {
    const { load, resolveId } = asPlugin({ routes: false });
    expect(resolveId.call(stub, 'mote:routes')).toBeNull();
    expect(load.call(stub, '\0mote:routes')).toBeNull();
  });

  it('mote:routes/server называет server-модули, mote:routes — нет', () => {
    const { load, resolveId } = asPlugin();
    const serverId = resolveId.call(stub, 'mote:routes/server');
    expect(serverId).toBe('\0mote:routes/server');
    expect(load.call(stub, serverId ?? '')).toContain("loader: () => import('/src/pages/blog/index.server.ts')");
    // Клиентская таблица не знает ни одного server-файла: иначе `db` приедет в бандл браузера (6).
    expect(load.call(stub, '\0mote:routes')).not.toContain('.server.ts');
  });

  it('server-модуль из клиентского кода не доходит до сборки', () => {
    const { resolveId } = asPlugin();
    const err = thrown(() =>
      resolveId.call({ environment: { name: 'client' } }, './blog/index.server.ts', '/src/main.ts'),
    );
    expect(err.code).toBe('E_SERVER_MODULE_IN_CLIENT');
    expect(JSON.stringify(err.details)).toContain('main.ts');
    // В ssr-окружении тот же импорт — обычный модуль: плагин его не трогает.
    expect(resolveId.call({ environment: { name: 'ssr' } }, './blog/index.server.ts')).toBeNull();
    // Когда окружение не определить, отказа тоже нет: ошибиться дороже, чем пропустить.
    expect(resolveId.call(stub, './blog/index.server.ts')).toBeNull();
  });

  it('папка [slug] находится и в написании браузера, где скобки — проценты (8)', () => {
    const { resolveId } = asPlugin();
    const at = path.join(FIXTURES, 'src', 'pages', 'blog', '[slug]', 'index.html').replaceAll('\\', '/');
    // Браузер приводит url к такой форме сам: `import('/a/[b]')` уходит в сеть уже `%5B` (8).
    expect(resolveId.call({ environment: { name: 'client' } }, '/src/pages/blog/%5Bslug%5D/index.html')).toBe(at);
    // Хвост запроса остаётся при адресе файла: `?import` и `?t=` — часть запроса, а не имени.
    expect(resolveId.call({ environment: { name: 'client' } }, '/src/pages/blog/%5Bslug%5D/index.html?import')).toBe(
      `${at}?import`,
    );
    // Тот же маркер в серверном окружении — обычный модуль: плагин его не трогает (6).
    expect(resolveId.call({ environment: { name: 'ssr' } }, '/src/pages/blog/%5Bslug%5D/index.client.ts')).toBe(
      path.join(FIXTURES, 'src', 'pages', 'blog', '[slug]', 'index.client.ts').replaceAll('\\', '/'),
    );
    // То, чего на диске нет, плагину не указ: решение остаётся за Vite, а не за выдуманным файлом.
    expect(resolveId.call(stub, '/src/pages/blog/%5Bnet-net%5D/index.html')).toBeNull();
    // Отказ находит server-модуль и в процентном написании: имя в ошибке — то, что лежит на диске (6).
    const err = thrown(() =>
      resolveId.call({ environment: { name: 'client' } }, '/src/pages/blog/%5Bslug%5D/index.server.ts'),
    );
    expect(err.code).toBe('E_SERVER_MODULE_IN_CLIENT');
    expect((err.details as { path?: string }).path).toContain('/blog/[slug]/index.server.ts');
  });

  it('папка страниц настраивается', () => {
    const { routeEntries } = asPlugin({ pages: 'src/pages/blog' });
    expect(routeEntries().map((e) => e.path)).toEqual(['/', '/:slug', '/:slug/edit']);
  });

  it('изменение под папками сбрасывает модуль таблицы', () => {
    const plugin = asPlugin();
    const module = { id: '\0mote:routes' };
    let invalidated: unknown[] = [];
    const server = {
      moduleGraph: {
        getModuleById: (id: string) => (id === '\0mote:routes' ? module : null),
        invalidateModule: (m: unknown) => invalidated.push(m),
      },
    };
    plugin.configureServer.call(stub, server);

    plugin.watchChange.call(stub, path.join(PAGES, 'blog', 'new', 'index.html'));
    expect(invalidated).toEqual([module]);

    invalidated = [];
    plugin.watchChange.call(stub, path.join(FIXTURES, 'card', 'index.client.ts'));
    expect(invalidated).toEqual([]);
  });

  it('несуществующая папка — пустая таблица, не бросок', () => {
    const { routeEntries } = asPlugin({ pages: 'src/nowhere' });
    expect(routeEntries()).toEqual([]);
  });

  it('dev-таблица принимает обновление сама (8)', () => {
    const { configResolved, load } = asPlugin();
    configResolved({ isProduction: false, root: FIXTURES });
    const source = load.call(stub, '\0mote:routes') ?? '';
    expect(source).toContain("import { hotRoutes, routeComponent } from '@mote-js/core';");
    // Граница — сама таблица: её импорт страницы динамический, и принять правку может только тот, кто её импортирует.
    expect(source).toContain('import.meta.hot.accept();');
    expect(source).toContain("import.meta.hot.on('mote:reload'");
    expect(source).toContain('hotRoutes(routes);');
  });

  it('production и серверная таблица горячего не знают', () => {
    const prod = asPlugin();
    prod.configResolved({ isProduction: true, root: FIXTURES });
    const built = prod.load.call(stub, '\0mote:routes') ?? '';
    // У сборки нет наблюдателя, которому можно ответить, а у сервера — страницы, которую перемонтировать (8).
    expect(built).not.toContain('import.meta.hot');
    expect(built).not.toContain('hotRoutes');

    const dev = asPlugin();
    dev.configResolved({ isProduction: false, root: FIXTURES });
    const serverTable = dev.load.call(stub, '\0mote:routes/server') ?? '';
    expect(serverTable).not.toContain('import.meta.hot');
    expect(serverTable).not.toContain('hotRoutes');
  });

  it('правка index.server.ts сбрасывает серверный граф и зовёт документ обратно (6, 8)', () => {
    const plugin = asPlugin();
    plugin.configResolved({ isProduction: false, root: FIXTURES });
    const sent: unknown[] = [];
    const dropped: string[] = [];
    const fileNode = { id: 'ssr-модуль-файла' };
    const tableNode = { id: '\0mote:routes/server' };
    const server = {
      environments: {
        ssr: {
          moduleGraph: {
            getModuleById: (id: string) => (id === '\0mote:routes/server' ? tableNode : null),
            getModulesByFile: () => new Set([fileNode]),
            invalidateModule: (mod: { id: string }) => dropped.push(mod.id),
          },
        },
      },
      moduleGraph: {
        getModuleById: () => null,
        invalidateModule() {
          // Ни один модуль не инвалидируется: в этом двойнике граф пуст.
        },
      },
      ws: { send: (message: unknown) => sent.push(message) },
    };
    plugin.configureServer.call(stub, server);

    plugin.watchChange.call(stub, path.join(PAGES, 'blog', 'index.server.ts'));
    // Модуль файла раньше таблицы: пересобранная таблица должна импортировать уже записанный файл, а не тот,
    // что успел осесть в кеше посреди записи (8).
    expect(dropped).toEqual(['ssr-модуль-файла', '\0mote:routes/server']);
    expect(sent).toEqual([{ data: { file: 'src/pages/blog/index.server.ts' }, event: 'mote:reload', type: 'custom' }]);

    sent.length = 0;
    dropped.length = 0;
    plugin.watchChange.call(stub, path.join(PAGES, 'blog', 'index.html'));
    expect(sent).toEqual([]);
    expect(dropped).toEqual(['ssr-модуль-файла', '\0mote:routes/server']);

    dropped.length = 0;
    plugin.watchChange.call(stub, path.join(FIXTURES, 'card', 'index.server.ts'));
    expect(sent).toEqual([]);
    expect(dropped).toEqual([]);
  });

  it('правка страницы отдаёт обновлению таблицу, а не документ (8)', () => {
    const plugin = asPlugin();
    plugin.configResolved({ isProduction: false, root: FIXTURES });
    const table = { id: '\0mote:routes' };
    const pageMod = { id: 'page-module' };
    const calls: unknown[][] = [];
    const server = {
      moduleGraph: {
        getModuleById: (id: string) => (id === '\0mote:routes' ? table : null),
        invalidateModule(...args: unknown[]) {
          calls.push(args);
        },
      },
    };
    const at = (file: string, modules: unknown[] = [pageMod]) => ({
      file,
      modules,
      read: () => '',
      server,
      timestamp: 111,
    });

    expect(plugin.handleHotUpdate(at(path.join(PAGES, 'blog', 'index.html')))).toEqual([table]);
    // Метка времени та же, что у события файла: без неё браузер снова импортирует старый модуль страницы (8).
    expect(calls).toEqual([
      [pageMod, undefined, 111, true],
      [table, new Set([pageMod]), 111, true],
    ]);
  });

  it('листы, серверные модули и чужие файлы остаются ответу Vite', () => {
    const plugin = asPlugin();
    plugin.configResolved({ isProduction: false, root: FIXTURES });
    const calls: unknown[][] = [];
    const server = {
      moduleGraph: {
        getModuleById: (id: string) => (id === '\0mote:routes' ? { id } : null),
        invalidateModule(...args: unknown[]) {
          calls.push(args);
        },
      },
    };
    const at = (file: string) => ({ file, modules: [], read: () => '', server, timestamp: 111 });

    // Лист чинит сам Vite, папки `card` таблицы не касаются, production-сборки наблюдатель не волнует (7.4, 8).
    expect(plugin.handleHotUpdate(at(path.join(PAGES, 'blog', 'index.css')))).toBeUndefined();
    expect(plugin.handleHotUpdate(at(path.join(PAGES, 'blog', 'index.server.ts')))).toBeUndefined();
    expect(plugin.handleHotUpdate(at(path.join(FIXTURES, 'card', 'index.ts')))).toBeUndefined();
    expect(plugin.handleHotUpdate(at(path.join(PAGES, 'blog', 'notes.md')))).toBeUndefined();
    expect(calls).toEqual([]);

    const prod = asPlugin();
    prod.configResolved({ isProduction: true, root: FIXTURES });
    expect(prod.handleHotUpdate(at(path.join(PAGES, 'blog', 'index.html')))).toBeUndefined();

    // Таблицы в графе нет — проект, который её не импортировал: передавать обновление некому (8).
    const bare = {
      moduleGraph: {
        getModuleById: () => null,
        invalidateModule() {
          // Вызов остаётся заглушкой: до таблицы дело не доходит, её нет.
        },
      },
    };
    expect(
      plugin.handleHotUpdate({
        file: path.join(PAGES, 'blog', 'index.html'),
        modules: [],
        read: () => '',
        server: bare,
        timestamp: 1,
      }),
    ).toBeUndefined();
  });
});

describe('обёртка сайта в плагине (4)', () => {
  // Обёртка лежит вне папки страниц, а фикстуры — в git: этот проект пишется на диск (7.1).
  const TMP = fileURLToPath(new URL('./tmp/plugin', import.meta.url));
  const root = path.join(TMP, 'обёртка');

  const BASE: Record<string, string> = {
    'src/layout.critical.css': 'html { background: #fff; }',
    'src/layout.css': 'body { color: #123; }',
    'src/layout.html': '<div class="shell"><nav>{site}</nav><main m-outlet></main></div>',
    'src/pages/about/index.html': '<h1>about</h1>',
    'src/pages/index.css': 'h1 { color: #b63; }',
    'src/pages/index.html': '<h1>home</h1>',
  };

  function shellProject(files: Record<string, string> = BASE): string {
    rmSync(root, { force: true, recursive: true });
    for (const [file, text] of Object.entries(files)) {
      const at = path.join(root, file);
      mkdirSync(path.dirname(at), { recursive: true });
      writeFileSync(at, `${text}\n`, 'utf8');
    }
    return root;
  }

  afterAll(() => {
    rmSync(TMP, { force: true, recursive: true });
  });

  it('файл рядом с папкой страниц читается без настройки', () => {
    const { load, routeEntries } = asPlugin({ root: shellProject(), typecheck: false });
    expect(routeEntries().map((e) => e.path)).toEqual(['/', '/about']);
    expect(routeEntries()[0]?.shell?.template).toBe('src/layout.html');
    // Обёртка въезжает и в клиентскую таблицу: именно её импортирует браузер, когда монтирует документ (5).
    expect(load.call(stub, '\0mote:routes') ?? '').toContain("import('/src/layout.html?mote-template')");
  });

  it('обёртка настраивается именем и выключается false', () => {
    const named = shellProject({ ...BASE, 'src/site.html': '<div m-outlet></div>' });
    expect(asPlugin({ root: named, shell: 'src/site', typecheck: false }).routeEntries()[0]?.shell?.template).toBe(
      'src/site.html',
    );
    // `false` — проект, которому достаточно одной обёртки папки страниц: уровня просто нет (4).
    expect(asPlugin({ root: named, shell: false, typecheck: false }).routeEntries()[0]?.shell).toBeNull();
  });

  it('правка обёртки пересобирает таблицу (4, 8)', () => {
    const plugin = asPlugin({ root: shellProject(), typecheck: false });
    const module = { id: '\0mote:routes' };
    let invalidated: unknown[] = [];
    const server = {
      moduleGraph: {
        getModuleById: (id: string) => (id === '\0mote:routes' ? module : null),
        invalidateModule: (m: unknown) => invalidated.push(m),
      },
    };
    plugin.configureServer.call(stub, server);

    plugin.watchChange.call(stub, path.join(root, 'src', 'layout.html'));
    // Обёртка не входит ни в одну папку скана, поэтому она в списке своих файлов названа отдельно (4).
    expect(invalidated).toContain(module);

    invalidated = [];
    plugin.watchChange.call(stub, path.join(root, 'assets', 'reset.css'));
    expect(invalidated).toEqual([]);
  });

  it('лист обёртки скоупится папкой, а глобальным его делает имя (7.2, 7.4)', () => {
    const { plugin } = asPlugin({
      root: shellProject({ ...BASE, 'src/global.css': 'body { color: #123; }' }),
      typecheck: false,
    });
    const api = plugin.api as {
      mote: {
        attachedCss: () => string[];
        criticalCss: () => string[];
        globalCss: () => string[];
        styleScope: (file: string) => null | string;
      };
    };
    // Обёртка — модуль: её разметка лежит рядом с листом, поэтому маркер есть у обоих (4, 7.1).
    expect(api.mote.styleScope(path.join(root, 'src', 'layout.css'))).toBe(
      api.mote.styleScope(path.join(root, 'src', 'layout.html')),
    );
    expect(api.mote.styleScope(path.join(root, 'src', 'pages', 'index.css'))).toBeTruthy();
    // Глобальность и то, что лист носит каждый документ, решает имя (7.2, 7.4).
    expect(api.mote.styleScope(path.join(root, 'src', 'global.css'))).toBeNull();
    expect(api.mote.criticalCss()).toContain('src/layout.critical.css');
    expect(api.mote.globalCss()).toEqual(['src/global.css']);
    expect(api.mote.attachedCss()).toEqual(['src/global.css', 'src/layout.critical.css']);
  });
});

describe('ошибки доходят до автора', () => {
  const file = path.join(FIXTURES, 'broken', 'index.html');

  it('структурная ошибка несёт код, файл и позицию', () => {
    const { transform } = asPlugin();
    const err = thrown(() => transform.call(stub, '<my-comp />', file));
    expect(err.code).toBe('E_SELF_CLOSING_CONTAINER');
    expect(err.id).toBe(file);
    expect([err.loc.line, err.loc.column]).toEqual([1, 1]);
    expect(err.frame).toContain('<my-comp />');
  });

  it('ошибка типа указывает на написанное имя в .html', () => {
    const { transform } = asPlugin();
    const err = thrown(() => transform.call(stub, '<p>{steps.nonexistent}</p>', file));
    expect(err.code).toBe('E_TEMPLATE_TYPE_ERROR');
    expect([err.loc.line, err.loc.column]).toEqual([1, 11]);
    expect(err.frame).toContain('nonexistent');
    expect(err.frame).toContain('TS2339');
  });

  it('остальные диагностики не теряются за первой', () => {
    const { transform } = asPlugin();
    const source = readFileSync(file, 'utf8');
    const err = thrown(() => transform.call(stub, source, file));
    const details = err.details as { count: number; others: string[] };
    expect(details.count).toBeGreaterThan(1);
    // Синтаксис идёт первым: пока `total +` не починен, остальное бессмысленно.
    const line = source.split('\n')[err.loc.line - 1] ?? '';
    expect(line).toContain('total +');
    expect(details.others.some((o) => o.includes('TS18047'))).toBe(true);
    expect(details.others.some((o) => o.includes('TS2339'))).toBe(true);
  });
});
