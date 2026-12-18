import { describe, expect, it } from 'vitest';

import { MoteError } from '../../src/err-code/index.js';
import { defineComponent } from '../../src/renderer/index.js';
import { compileRoutes, matchRoute } from '../../src/router/matcher.js';
import {
  assertOutlets,
  collectRouteFiles,
  generateRoutesModule,
  resolveComponent,
  resolveLevels,
  routeComponent,
  routeHead,
} from '../../src/router/routes.js';

import type { Members } from '../../src/renderer/index.js';
import type { RouteRecord } from '../../src/router/matcher.js';

/**
 * Таблица роутов (5): папки → записи, записи → компоненты. `collectRouteFiles` — функция над списком путей,
 * поэтому конвенция проверяется без файловой системы; скан папок отдаёт ровно этот список.
 */
const code = (run: () => unknown): string => {
  try {
    run();
  } catch (err) {
    return err instanceof MoteError ? err.code : `не MoteError: ${String(err)}`;
  }
  return 'броска не было';
};

const paths = (files: string[]) => collectRouteFiles(files).map((e) => e.path);

describe('collectRouteFiles', () => {
  const FILES = [
    'src/pages/index.html',
    'src/pages/about/index.html',
    'src/pages/blog/layout.html',
    'src/pages/blog/index.client.ts',
    'src/pages/blog/index.html',
    'src/pages/blog/[slug]/index.client.ts',
    'src/pages/blog/[slug]/index.css',
    'src/pages/blog/[slug]/index.html',
    'src/pages/blog/[slug]/edit/index.html',
    'src/pages/blog/list.css',
  ];

  it('папка — это путь, а индекс папки — сам этот путь', () => {
    expect(paths(FILES)).toEqual(['/', '/about', '/blog', '/blog/:slug', '/blog/:slug/edit']);
  });

  it('файлы-соседи в таблицу не попадают', () => {
    // `list.css` и `index.client.ts` без пары — соседи разметки, а не роуты.
    expect(collectRouteFiles(FILES).some((e) => e.path.includes('list'))).toBe(false);
    expect(paths(['src/pages/blog/list.css', 'src/pages/notes.md'])).toEqual([]);
  });

  it('layout и index одной папки — одна запись с двумя половинами', () => {
    const blog = collectRouteFiles(FILES).find((e) => e.path === '/blog');
    expect(blog?.layout?.template).toBe('src/pages/blog/layout.html');
    expect(blog?.page?.template).toBe('src/pages/blog/index.html');
    expect(blog?.file).toBe('src/pages/blog/index.html');
  });

  it('логика берётся рядом с разметкой и только по имени', () => {
    const post = collectRouteFiles(FILES).find((e) => e.path === '/blog/:slug');
    expect(post?.page).toEqual({
      logic: 'src/pages/blog/[slug]/index.client.ts',
      server: null,
      // Третий файл папки — её stylesheet (1.1, 7).
      style: 'src/pages/blog/[slug]/index.css',
      template: 'src/pages/blog/[slug]/index.html',
    });
    // Без `index.client.ts` страница живёт без состояния, а не с пустой ссылкой.
    const bare = collectRouteFiles(['src/pages/x/index.html']).find((e) => e.path === '/x');
    expect(bare?.page?.logic).toBeNull();
  });

  it('stylesheet без своей разметки — не маршрут', () => {
    // `list.css` стоит рядом с `index.html`, а не рядом с `list.html`: скоуп ему выдать некому (7.1).
    expect(collectRouteFiles(FILES).find((e) => e.path === '/blog')?.page?.style).toBeNull();
  });

  it('index.server.ts папки — её server-модуль, layout получает свой', () => {
    const table = collectRouteFiles([
      'src/pages/blog/layout.html',
      'src/pages/blog/layout.server.ts',
      'src/pages/blog/index.html',
      'src/pages/blog/index.server.ts',
      'src/pages/blog/edit.server.ts',
    ]);
    const blog = table.find((e) => e.path === '/blog');
    expect(blog?.page?.server).toBe('src/pages/blog/index.server.ts');
    expect(blog?.layout?.server).toBe('src/pages/blog/layout.server.ts');
    // У `edit.server.ts` нет разметки: это данные чужой страницы, своей записи в таблице нет.
    expect(table.some((e) => e.path === '/blog/edit')).toBe(false);
  });

  it('папка только с layout — запись без страницы', () => {
    const table = collectRouteFiles(['src/pages/app/layout.html', 'src/pages/app/tab/index.html']);
    expect(table.map((e) => e.path)).toEqual(['/app', '/app/tab']);
    const app = table[0];
    expect(app?.layout?.template).toBe('src/pages/app/layout.html');
    expect(app?.page).toBeNull();
    // `file` тогда указывает на сам layout: именно его ищет автор сообщения об ошибке.
    expect(app?.file).toBe('src/pages/app/layout.html');
  });

  it('второе имя разметки в папке — ошибка, а не маршрут', () => {
    // Страница живёт в папке своего имени: `about.html` был бы `/about`, но тогда `layout.html`
    // значил бы то обёртку, то страницу — и отличить их можно только подчёркиванием.
    expect(code(() => collectRouteFiles(['src/pages/about.html']))).toBe('E_ROUTE_FILE_NAME');
    expect(code(() => collectRouteFiles(['src/pages/blog/[slug]/edit.html']))).toBe('E_ROUTE_FILE_NAME');
    expect(paths(['src/pages/about/index.html', 'src/pages/blog/[slug]/edit/index.html'])).toEqual([
      '/about',
      '/blog/:slug/edit',
    ]);
  });

  it('несколько скобок в пути и `:slug` в имени папки читаются одинаково', () => {
    expect(paths(['src/pages/a/[x]/[y]/index.html'])).toEqual(['/a/:x/:y']);
  });

  it('папка скана настраивается', () => {
    expect(paths(['app/routes/index.html', 'app/routes/layout.html'])).toEqual([]);
    expect(collectRouteFiles(['app/routes/home/index.html'], { pagesDir: 'app/routes' }).map((e) => e.path)).toEqual([
      '/home',
    ]);
  });

  it('порядок записей — от коротких путей к длинным', () => {
    // Глубина важна не матчингу, а человеку: так таблица читается как дерево папок (4).
    expect(paths(FILES)).toEqual(paths([...FILES].reverse()));
  });
});

describe('обёртка сайта (4)', () => {
  const SHELL = ['src/layout.html', 'src/pages/index.html', 'src/pages/blog/layout.html', 'src/pages/blog/index.html'];
  const at = (files: string[], options = {}) => collectRouteFiles(files, options).find((e) => e.path === '/');

  it('layout над папкой страниц — не путь, а уровень каждой цепочки', () => {
    const table = collectRouteFiles(SHELL);
    // Обёртка сама по себе роут не даёт: её файл лежит вне скана.
    expect(table.map((e) => e.path)).toEqual(['/', '/blog']);
    expect(table.find((e) => e.path === '/')?.shell?.template).toBe('src/layout.html');
    // `src/pages/layout.html` при этом остаётся обёрткой папки страниц, а не сайта: их два имени не путают.
    expect(table.find((e) => e.path === '/blog')?.shell).toBeNull();
  });

  it('обёртка не отменяет layout собственной папки', () => {
    const root = at(['src/layout.html', 'src/pages/layout.html', 'src/pages/index.html']);
    expect(root?.shell?.template).toBe('src/layout.html');
    expect(root?.layout?.template).toBe('src/pages/layout.html');
  });

  it('без обёртки таблица ровно та, что была до неё', () => {
    expect(collectRouteFiles(SHELL.slice(1)).every((e) => e.shell === null)).toBe(true);
  });

  it('обёртка без своей страницы — запись `/` только с обёрткой', () => {
    const table = collectRouteFiles(['src/layout.html', 'src/pages/about/index.html']);
    expect(table.map((e) => e.path)).toEqual(['/', '/about']);
    expect(table[0]?.page).toBeNull();
    expect(table[0]?.layout).toBeNull();
    // `file` указывает на разметку обёртки: именно её откроет автор по сообщению об ошибке (4).
    expect(table[0]?.file).toBe('src/layout.html');
  });

  it('логика, server-модуль и лист обёртки читаются теми же именами', () => {
    const shell = at([
      'src/layout.html',
      'src/layout.client.ts',
      'src/layout.server.ts',
      'src/layout.css',
      'src/pages/index.html',
    ]);
    expect(shell?.shell).toEqual({
      logic: 'src/layout.client.ts',
      server: 'src/layout.server.ts',
      style: 'src/layout.css',
      template: 'src/layout.html',
    });
  });

  it('обёрткой не становится файл внутри папки страниц', () => {
    // Назвать `src/pages/layout.html` обёрткой значило бы обернуть цепочку одним и тем же файлом дважды.
    const root = at(['src/pages/layout.html', 'src/pages/index.html'], { shellFile: 'src/pages/layout.html' });
    expect(root?.shell).toBeNull();
    expect(root?.layout?.template).toBe('src/pages/layout.html');
  });

  it('обёртка настраивается именем и выключается false', () => {
    const moved = collectRouteFiles(['app/shell.html', 'app/pages/index.html'], {
      pagesDir: 'app/pages',
      shellFile: 'app/shell.html',
    });
    expect(moved.map((e) => [e.path, e.shell?.template])).toEqual([['/', 'app/shell.html']]);
    expect(collectRouteFiles(SHELL, { shellFile: false }).every((e) => e.shell === null)).toBe(true);
  });
});

describe('generateRoutesModule', () => {
  const ENTRIES = collectRouteFiles([
    'src/pages/index.html',
    'src/pages/blog/layout.html',
    'src/pages/blog/layout.css',
    'src/pages/blog/[slug]/index.html',
    'src/pages/blog/[slug]/index.client.ts',
  ]);

  it('каждая половина записи — отдельный динамический импорт', () => {
    const source = generateRoutesModule(ENTRIES);
    // Lazy по умолчанию (5): кривой чанк не должен попадать в первый бандл страницы.
    expect(source).toContain("() => import('src/pages/blog/%5Bslug%5D/index.html?mote-template')");
    expect(source).toContain("() => import('src/pages/blog/%5Bslug%5D/index.client.ts')");
    expect(source).toContain('path: "/blog/:slug"');
  });

  it('скобки в id кодируются, чтобы импорт был читаем и виндой, и сборкой', () => {
    const source = generateRoutesModule(ENTRIES);
    expect(source).toContain('%5Bslug%5D');
    expect(source).not.toContain("import('src/pages/blog/[");
  });

  it('разметка под своим маркером: для сборщика голый .html — страница сайта (8)', () => {
    // Без хвоста `vite:build-html` прогоняет модуль через свою html-строку и разбирает сгенерированный код как
    // разметку — сборка падает на первом же `{` описателя.
    const source = generateRoutesModule(ENTRIES);
    expect(source).toContain("import('src/pages/index.html?mote-template')");
    // Логика и лист — обычные модули: маркер нужен только разметке.
    expect(source).toContain("import('src/pages/blog/layout.css')");
    expect(source).toContain("import('src/pages/blog/%5Bslug%5D/index.client.ts')");
  });

  it('разметка, логика и стиль склеиваются одним routeView', () => {
    const source = generateRoutesModule(ENTRIES);
    expect(source).toContain('routeComponent(');
    expect(source).toContain('Promise.all([template(), logic ? logic() : null, style ? style() : null])');
    // `layout` есть не у каждой записи: у `/` его нет, и импорта лишнего тоже нет.
    expect(source).toContain('layout: () => routeView');
    expect(source.split('layout:').length - 1).toBe(1);
  });

  it('stylesheet папки импортируется третьим и ждёт до компонента', () => {
    // Порядок важнее значения: CSS должен попасть в документ раньше, чем смонтируется первый элемент (7.4).
    const source = generateRoutesModule(ENTRIES);
    // `layout.css` принадлежит `layout.html`, а не соседнему `index.html`: уровням — свои скоупы (7.1).
    expect(source).toContain(
      "routeView(() => import('src/pages/blog/layout.html?mote-template'), null, () => import('src/pages/blog/layout.css'))",
    );
    expect(source).toContain('layoutStyle: "src/pages/blog/layout.css"');
    // Значение модуля выбрасывается: нужен сам факт загрузки, а не её результат.
    expect(source).toContain('.then(([markup, behaviour]) =>');
    // У папки без своего CSS третий аргумент — null, пустого импорта в чанке нет.
    expect(source).toContain("routeView(() => import('src/pages/index.html?mote-template'), null, null)");
    expect(source).not.toContain('style: "');
  });

  it('таблица сервера называет лист, но не тянет его в свой граф (8)', () => {
    // Рендер пишет `<head>` по имени файла; компилировать CSS — дело браузера, и ssr-графу до листа нет дела.
    const source = generateRoutesModule(ENTRIES, { styles: false });
    expect(source).not.toContain(".css')");
    expect(source).toContain('layoutStyle: "src/pages/blog/layout.css"');
    expect(source).toContain("routeView(() => import('src/pages/blog/layout.html?mote-template'), null, null)");
  });

  it('пути отдаёт resolve плагина', () => {
    const source = generateRoutesModule(ENTRIES, { resolve: (file) => `/@fs/${file}` });
    expect(source).toContain("import('/@fs/src/pages/index.html?mote-template')");
  });

  it('модуль экспортирует таблицу и default', () => {
    const source = generateRoutesModule(ENTRIES);
    expect(source).toContain('export const routes = [');
    expect(source).toContain('export default routes;');
  });

  describe('обёртка сайта (4)', () => {
    const WITH_SHELL = collectRouteFiles([
      'src/layout.html',
      'src/layout.server.ts',
      'src/layout.css',
      'src/pages/index.html',
    ]);

    it('обёртка — свой импорт до компонента записи', () => {
      const source = generateRoutesModule(WITH_SHELL);
      expect(source).toContain(
        "shell: () => routeView(() => import('src/layout.html?mote-template'), null, () => import('src/layout.css'))",
      );
      // Порядок строк — это порядок уровней: обёртка внешняя, и читают её раньше страницы (4).
      expect(source.indexOf('    shell:')).toBeLessThan(source.indexOf('    component:'));
    });

    it('сервер обёртки называется, но в клиентский бандл не попадает', () => {
      const server = generateRoutesModule(WITH_SHELL);
      expect(server).toContain('shellServer: true,');
      expect(server).toContain("shellLoader: () => import('src/layout.server.ts')");
      expect(server).toContain('shellStyle: "src/layout.css"');
      const client = generateRoutesModule(WITH_SHELL, { loaders: false });
      expect(client).toContain('shellServer: true,');
      expect(client).not.toContain('src/layout.server.ts');
    });

    it('таблица сервера называет лист обёртки, но не тянет его в свой граф (8)', () => {
      const source = generateRoutesModule(WITH_SHELL, { styles: false });
      expect(source).toContain("shell: () => routeView(() => import('src/layout.html?mote-template'), null, null)");
      expect(source).toContain('shellStyle: "src/layout.css"');
    });
  });

  describe('серверные модули (6)', () => {
    const WITH_LOAD = collectRouteFiles([
      'src/pages/blog/layout.html',
      'src/pages/blog/layout.server.ts',
      'src/pages/blog/index.html',
      'src/pages/blog/index.server.ts',
    ]);

    it('таблица сервера называет index.server.ts папки', () => {
      const source = generateRoutesModule(WITH_LOAD);
      expect(source).toContain("loader: () => import('src/pages/blog/index.server.ts')");
      // layout — другой файл и другой уровень, поэтому и поле у него своё.
      expect(source).toContain("layoutLoader: () => import('src/pages/blog/layout.server.ts')");
    });

    it('таблица клиента не знает ни об одном server-модуле', () => {
      // Иначе `db` попадёт в бандл браузера вместе с таблицей, и никто это не заметит.
      const source = generateRoutesModule(WITH_LOAD, { loaders: false });
      expect(source).not.toContain('.server.ts');
      expect(source).not.toContain('loader:');
      expect(source).toContain('component: () => routeView');
    });

    it('клиент отмечает уровень с данными, не называя их модуля (8.5)', () => {
      // Один boolean — единственная улика, по которой навигация понимает, что у уровня есть что спрашивать.
      const client = generateRoutesModule(WITH_LOAD, { loaders: false });
      expect(client).toContain('server: true,');
      expect(client).toContain('layoutServer: true,');
      expect(client).not.toContain('.server.ts');
      // Серверная таблица получает те же поля: её они не трогают, `load` читается через геттер ниже.
      const server = generateRoutesModule(WITH_LOAD);
      expect(server).toContain('server: true,');
      expect(server).toContain('layoutServer: true,');
      expect(server).toContain("loader: () => import('src/pages/blog/index.server.ts')");
    });

    it('папка без server-модуля остаётся без маркера', () => {
      const plain = collectRouteFiles([
        'src/pages/index.html',
        'src/pages/blog/layout.html',
        'src/pages/blog/index.html',
      ]);
      expect(generateRoutesModule(plain, { loaders: false })).not.toContain('server:');
    });
  });
});

describe('routeComponent', () => {
  it('разметка одной строки становится компонентом', () => {
    const component = routeComponent('<p>{msg}</p>');
    expect(component.ast().nodes).toBeTruthy();
    expect(component.definition.template).toBe('<p>{msg}</p>');
  });

  it('дескриптор плагина (`file` + `source`) принимается как разметка', () => {
    const component = routeComponent({ file: 'src/pages/x.html', source: '<b>x</b>' });
    expect(component.ast().elements[0]?.tag).toBe('b');
  });

  it('логика без template получает разметку папки', () => {
    const component = routeComponent('<i>{n}</i>', { state: () => ({ n: 1 }) });
    expect(component.definition.state?.({})).toEqual({ n: 1 });
    expect(component.ast().elements[0]?.tag).toBe('i');
  });

  it('готовый компонент со своим template остаётся как есть', () => {
    const built = defineComponent({ template: '<u>own</u>' });
    expect(routeComponent('<b>ignored</b>', built)).toBe(built);
  });

  it('готовый компонент без template получает разметку, не теряя логику', () => {
    // Ordinary case of the convention: `defineComponent` next to `index.html` (1.1).
    const built = defineComponent({ name: 'post', state: () => ({ seen: true }) });
    const merged = routeComponent('<em>x</em>', built);
    expect(merged).not.toBe(built);
    expect(merged.name).toBe('post');
    expect(merged.definition.state?.({})).toEqual({ seen: true });
    expect(merged.ast().elements[0]?.tag).toBe('em');
  });

  it('папка без разметки и без логики — E_TEMPLATE_MISSING', () => {
    expect(code(() => routeComponent(null))).toBe('E_TEMPLATE_MISSING');
  });
});

describe('resolveComponent', () => {
  it('ленивая форма дожидается и разбирает namespace', async () => {
    const component = await resolveComponent(() => Promise.resolve({ default: { template: '<s>lazy</s>' } }));
    expect(component.ast().elements[0]?.tag).toBe('s');
  });

  it('обычный компонент проходит насквозь', async () => {
    const built = defineComponent({ template: '<u>now</u>' });
    expect(await resolveComponent(built)).toBe(built);
  });

  it('thunk, вернувший промис, тоже дожидается', async () => {
    const component = await resolveComponent(() => Promise.resolve(() => ({ template: '<q>t</q>' })));
    expect(component.ast().elements[0]?.tag).toBe('q');
  });
});

describe('resolveLevels', () => {
  const ROUTES: RouteRecord[] = [
    { component: { template: '<h1>index</h1>' }, layout: { template: '<main m-outlet></main>' }, path: '/blog' },
    {
      component: { template: '<h1>{params.slug}</h1>' },
      layout: { template: '<main m-outlet></main>' },
      path: '/blog/[slug]',
    },
  ];
  const levelsFor = async (url: string) => {
    const match = matchRoute(compileRoutes(ROUTES), url);
    if (!match) {
      throw new Error('нет матча');
    }
    return resolveLevels(match.levels, match.url);
  };

  it('пропсы уровня — url и params, без распыления имён', () => {
    // Шаблон читает `params.slug` (4): список имён пропсов не должен зависеть от паттерна.
    return levelsFor('/blog/post-1').then((levels) => {
      const page = levels.at(-1);
      expect(page?.props.params).toEqual({ slug: 'post-1' });
      expect(page?.props.url).toBe('/blog/post-1');
      expect('slug' in (page?.props ?? {})).toBe(false);
    });
  });

  it('layout без m-outlet, под которым есть уровень, — E_LAYOUT_NO_OUTLET', async () => {
    const broken = matchRoute(
      compileRoutes([
        { layout: { template: '<main>заглушка</main>' }, path: '/blog' },
        { component: { template: '<p>x</p>' }, path: '/blog/[slug]' },
      ]),
      '/blog/post-1',
    );
    if (!broken) {
      throw new Error('нет матча');
    }
    let seen = '';
    try {
      await resolveLevels(broken.levels, broken.url);
    } catch (err) {
      seen = err instanceof MoteError ? err.code : String(err);
    }
    expect(seen).toBe('E_LAYOUT_NO_OUTLET');
  });

  it('страница — последний уровень, и проверять её outlet не за чем', async () => {
    const only = matchRoute(compileRoutes([{ component: { template: '<p>нет outlet</p>' }, path: '/x' }]), '/x');
    const levels = await resolveLevels(only!.levels, only!.url);
    expect(levels).toHaveLength(1);
    expect(() => {
      assertOutlets(levels);
    }).not.toThrow();
  });
});

describe('routeHead', () => {
  const headOf = async (routes: RouteRecord[], url: string) => {
    const match = matchRoute(compileRoutes(routes), url);
    if (!match) {
      throw new Error('нет матча');
    }
    return routeHead(await resolveLevels(match.levels, match.url));
  };

  it('строка уходит в head как написана, title достаётся из неё', async () => {
    const head = await headOf(
      [{ component: { head: '<title>Икс</title><meta name="k" content="v">', template: '<p>x</p>' }, path: '/x' }],
      '/x',
    );
    expect(head.title).toBe('Икс');
    expect(head.html).toContain('<meta name="k" content="v">');
  });

  it('объект собирает title и description', async () => {
    const head = await headOf(
      [{ component: { head: { description: 'Описание', title: 'Заголовок' }, template: '<p>x</p>' }, path: '/x' }],
      '/x',
    );
    expect(head.title).toBe('Заголовок');
    expect(head.html).toContain('<title>Заголовок</title>');
    expect(head.html).toContain('<meta name="description" content="Описание">');
  });

  it('head может быть функцией от пропсов уровня', async () => {
    const head = await headOf(
      [
        {
          component: {
            head: (props: Members) => ({ title: `Пост ${String((props.params as { slug?: string }).slug)}` }),
            template: '<p>x</p>',
          },
          path: '/x/[slug]',
        },
      ],
      '/x/one',
    );
    expect(head.title).toBe('Пост one');
  });

  it('страница важнее layout, а title берётся у самой страницы', async () => {
    const head = await headOf(
      [
        {
          component: { template: '<h1>i</h1>' },
          layout: { head: '<title>Блог</title>', template: '<main m-outlet></main>' },
          path: '/blog',
        },
        {
          component: { head: '<title>Пост</title>', template: '<h1>p</h1>' },
          layout: { template: '<main m-outlet></main>' },
          path: '/blog/[slug]',
        },
      ],
      '/blog/one',
    );
    expect(head.title).toBe('Пост');
    // Внутренний head идёт первым: документ берёт первый `<title>`, а их два (5).
    expect(head.html.indexOf('Пост')).toBeLessThan(head.html.indexOf('Блог'));
  });

  it('уровень без head ничего не добавляет', async () => {
    const head = await headOf([{ component: { template: '<p>x</p>' }, path: '/x' }], '/x');
    expect(head).toEqual({ html: '', title: null });
  });
});
