import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';

import { isMoteError } from '../../src/err-code/index.js';
import { DATA_ELEMENT_ID } from '../../src/index.js';
import { defineMiddleware } from '../../src/server/index.js';
import { prerenderApp } from '../../src/vite/build.js';

import type { BuildOptions } from '../../src/vite/build.js';

const MODULE = "import { defineLoader, redirect } from '@mote-js/core/server';\n";
/**
 * Статический экспорт (8): `npm run build --ssg` превращает таблицу маршрутов в папку документов.
 *
 * Настоящего `vite build` здесь нет — он один в `tmp/verify-build.mjs`; этому хватит манифеста, записанного
 * руками: важно, что список url собирается из `prerender` папок, документ рисуется тем же `createHandler`,
 * что стоит в production, и рядом ложится клиентский бандль.
 */
// Подпапка своя: параллельные `dev.test.ts` и `build.test.ts` стирают `tmp` целиком в своём `afterAll`.
const SRC = fileURLToPath(new URL('../../src', import.meta.url));

/** Псевдонимы вместо `dist`: сервер прогона грузит те же исходники, что и проверка (8). */
const ALIAS = [
  { find: /^@mote-js\/core\/server$/, replacement: path.join(SRC, 'server', 'index.ts') },
  { find: /^@mote-js\/core\/vite$/, replacement: path.join(SRC, 'vite', 'index.ts') },
  { find: /^@mote-js\/core$/, replacement: path.join(SRC, 'index.ts') },
];

const TMP = fileURLToPath(new URL('./tmp/ssg', import.meta.url));

const hasFile = (root: string, file: string): boolean => existsSync(path.join(root, 'dist', 'public', file));

const read = (root: string, file: string): string => readFileSync(path.join(root, 'dist', 'public', file), 'utf8');

/** Проект целиком: статическая страница, динамическая со списком, редирект и клиентский бандль. */
function appFiles(): Record<string, string> {
  return {
    'dist/client/.vite/manifest.json': [
      '{',
      '  "src/index.ts": { "file": "assets/index-abc.js", "src": "src/index.ts", "isEntry": true, "css": ["assets/index-xyz.css"] },',
      '  "src/pages/blog/index.css": { "file": "assets/blog-def.css", "src": "src/pages/blog/index.css" }',
      '}',
      '',
    ].join('\n'),
    'dist/client/assets/blog-def.css': 'h1 { color: #123; }\n',
    // То, что оставил после себя прогон клиента: скрипт, лист и манифест, который копировать не надо (8).
    'dist/client/assets/index-abc.js': 'console.log(1);\n',
    'dist/client/assets/index-xyz.css': 'h1 { color: #b63; }\n',
    'src/index.server.ts': 'export const started = true;\n',
    'src/index.ts': [
      "import { createRouter } from '@mote-js/core';",
      "import { routes } from 'mote:routes';",
      '',
      'export const router = createRouter({ routes, container: document.body });',
      'await router.start();',
      '',
    ].join('\n'),
    'src/pages/blog/[slug]/index.html': '<h2>{data?.post}</h2>\n',
    'src/pages/blog/[slug]/index.server.ts': [
      MODULE.trimEnd(),
      '',
      'export const load = defineLoader(({ params }) => ({ post: `запись ${params.slug}` }));',
      "export const prerender = () => ['two', 'one'];",
      '',
    ].join('\n'),
    'src/pages/blog/index.css': 'h1 { color: #123; }\n',
    'src/pages/blog/index.html': '<h1>блог</h1>\n',
    'src/pages/index.html': '<h1>{data?.title}</h1>\n<!-- заметка автора -->\n',
    'src/pages/index.server.ts': `${MODULE}export const load = defineLoader(() => ({ title: 'главная' }));\n`,
    'src/pages/old/index.html': '<h1>старая</h1>\n',
    'src/pages/old/index.server.ts': `${MODULE}export const load = defineLoader(() => { throw redirect('/'); });\n`,
  };
}

function exportSite(root: string, ssg: BuildOptions['ssg'] = true): Promise<Awaited<ReturnType<typeof prerenderApp>>> {
  return prerenderApp({
    config: { logLevel: 'silent', resolve: { alias: ALIAS } },
    plugin: { typecheck: false },
    root,
    ssg,
  });
}

function project(name: string, files: Record<string, string> = appFiles()): string {
  const root = path.join(TMP, name);
  rmSync(root, { force: true, recursive: true });
  for (const [file, text] of Object.entries(files)) {
    const at = path.join(root, file);
    mkdirSync(path.dirname(at), { recursive: true });
    writeFileSync(at, text, 'utf8');
  }
  return root;
}

/** Проект под именем и его же экспорт — пара строк, которые повторяются в каждой проверке. */
async function site(
  name: string,
  ssg: BuildOptions['ssg'] = true,
  files?: Record<string, string>,
): Promise<{ result: Awaited<ReturnType<typeof prerenderApp>>; root: string }> {
  const root = project(name, files);
  return { result: await exportSite(root, ssg), root };
}

afterAll(() => {
  rmSync(TMP, { force: true, recursive: true });
});

describe('экпорт документов (8)', () => {
  it('`ssg` пишет dist/public, список берётся из prerender папки', async () => {
    const { result, root } = await site('site-basic');
    expect(result.dir).toBe(path.join(root, 'dist', 'public'));
    expect(result.urls).toEqual(['/', '/blog', '/blog/one', '/blog/two', '/old']);
    // Маркер области видимости тега здесь ни при чём: важно, что данные доехали до разметки (7.1).
    expect(read(root, 'index.html')).toContain('главная</h1>');
    expect(read(root, path.join('blog', 'one', 'index.html'))).toContain('запись one</h2>');
    // Данные уходят в документ, как в ответе сервера: гидратация не стоит второго запроса (6).
    expect(read(root, path.join('blog', 'two', 'index.html'))).toContain(`id="${DATA_ELEMENT_ID}"`);
    expect(read(root, path.join('blog', 'index.html'))).toContain('блог</h1>');
  });

  it('комментарии автора из экспорта убраны, якоря гидратации остались (2.12, 4)', async () => {
    const { root } = await site('site-comments');
    const home = read(root, 'index.html');
    expect(home).not.toContain('заметка автора');
    expect(home).toContain('<!--mt ');
    const withComments = await site('site-comments-on', { comments: true });
    expect(read(withComments.root, 'index.html')).toContain('заметка автора');
  });

  it('скрипт и лист берутся из манифеста, сам манифест наружу не идёт (8)', async () => {
    const { root } = await site('site-assets');
    const home = read(root, 'index.html');
    expect(home).toContain('<script type="module" src="/assets/index-abc.js"></script>');
    // Лист входа идёт в документ текстом: сборка уже прогнала PostCSS, и второй запрос к тому же файлу не нужен (7.4, 8).
    expect(home).toContain('<style>h1 { color: #b63; }');
    // Свой лист маршрута — ссылкой, как в ответе dev-сервера, только из бандля (7.4).
    expect(read(root, path.join('blog', 'index.html'))).toContain('href="/assets/blog-def.css"');
    expect(hasFile(root, path.join('assets', 'index-abc.js'))).toBe(true);
    expect(hasFile(root, path.join('assets', 'blog-def.css'))).toBe(true);
    expect(hasFile(root, path.join('.vite', 'manifest.json'))).toBe(false);
  });

  it('assets: false оставляет одни документы, стили выключаются отдельно (8)', async () => {
    const { root } = await site('site-no-assets', { assets: false });
    expect(hasFile(root, 'index.html')).toBe(true);
    expect(hasFile(root, path.join('assets', 'index-abc.js'))).toBe(false);
    const quiet = await site('site-no-styles', { styles: false });
    // Без сборщика стилей документ не называет ни одного листа: вход тянет их сам (7.4).
    expect(read(quiet.root, 'index.html')).not.toContain('color: #b63');
  });

  it('редирект loader’а становится страницей переезда, а не пустым файлом (6, 8)', async () => {
    const { root } = await site('site-redirect');
    const moved = read(root, path.join('old', 'index.html'));
    expect(moved).toContain('<meta http-equiv="refresh" content="0; url=/">');
    expect(moved).toContain('<a href="/">');
  });

  it('прошлый экспорт стирается, папка вне dist остаётся на месте (8)', async () => {
    const root = project('site-stale', {
      ...appFiles(),
      'dist/public/removed.html': '<h1>старое</h1>\n',
      'site/keep.html': '<h1>живёт</h1>\n',
    });
    await exportSite(root);
    expect(existsSync(path.join(root, 'dist', 'public', 'removed.html'))).toBe(false);
    // `dir` вне сборки — чужая папка: документы в неё пишутся, то, что в ней лежало, остаётся (8).
    await exportSite(root, { dir: 'site' });
    expect(existsSync(path.join(root, 'site', 'index.html'))).toBe(true);
    expect(existsSync(path.join(root, 'site', 'keep.html'))).toBe(true);
  });

  it('своя outDir уносит и экспорт: экспорт лежит рядом с бандлями (8)', async () => {
    const files = Object.fromEntries(
      Object.entries(appFiles()).map(([name, text]) => [name.replace('dist/client', 'build/client'), text]),
    );
    const root = project('site-out', files);
    const result = await prerenderApp({
      config: { logLevel: 'silent', resolve: { alias: ALIAS } },
      outDir: 'build',
      plugin: { typecheck: false },
      root,
    });
    expect(result.dir).toBe(path.join(root, 'build', 'public'));
    expect(existsSync(path.join(root, 'build', 'public', 'index.html'))).toBe(true);
    // Бандль клиента копируется туда же, куда легли документы (8).
    expect(existsSync(path.join(root, 'build', 'public', 'assets', 'index-abc.js'))).toBe(true);
  });

  it('маршрут, который нечем заполнить, остаётся серверу и называется в skipped (8)', async () => {
    const files = { ...appFiles(), 'src/pages/search/[q]/index.html': '<h1>{params.q}</h1>\n' };
    const { result, root } = await site('site-skipped', true, files);
    expect(result.skipped).toEqual(['/search/:q']);
    expect(existsSync(path.join(root, 'dist', 'public', 'search'))).toBe(false);
    const err = await site('site-missing', { missing: 'error' }, files).catch((e: unknown) => e);
    expect(isMoteError(err)).toBe(true);
    expect((err as { code: string }).code).toBe('E_PRERENDER_PARAM');
  });

  it('одна страница, названная дважды, — E_PRERENDER_COLLISION, а не молчаливая перезапись (8)', async () => {
    // `one` из списка папки и `%6Fne` из ручного списка — один файл: кто из них прав, решает запись (8).
    const err = await site('site-collide', { urls: ['/blog/%6Fne'] }).catch((e: unknown) => e);
    expect(isMoteError(err)).toBe(true);
    expect((err as { code: string }).code).toBe('E_PRERENDER_COLLISION');
    expect((err as { message: string }).message).toContain('/blog/');
  });

  it('middleware участвует в экспорте, ответ не-документ останавливает сборку (6, 8)', async () => {
    const served = await site('site-gated', {
      middleware: defineMiddleware(async (view, next) =>
        view.path === '/blog'
          ? new Response('<!doctype html><h1>от middleware</h1>', {
              headers: { 'content-type': 'text/html; charset=utf-8' },
            })
          : await next(),
      ),
    });
    expect(read(served.root, path.join('blog', 'index.html'))).toContain('от middleware');
    const broken = await site('site-broken', {
      middleware: defineMiddleware(async () => new Response('упало', { status: 503 })),
    }).catch((e: unknown) => e);
    expect(isMoteError(broken)).toBe(true);
    expect((broken as { code: string }).code).toBe('E_PRERENDER_STATUS');
    expect((broken as { message: string }).message).toContain('/');
  });

  it('без клиентского манифеста экспорт падает, а не пишет пути из `src` (8)', async () => {
    // Манифест — единственное, откуда берутся хешеные имена: без него документ вышел бы с битыми тэгами.
    const files = { ...appFiles() };
    delete files['dist/client/.vite/manifest.json'];
    const root = project('site-no-manifest', files);
    const err = await exportSite(root).catch((e: unknown) => e);
    expect(isMoteError(err)).toBe(true);
    expect((err as { code: string }).code).toBe('E_MANIFEST_MISSING');
    expect((err as { message: string }).message).toContain('manifest.json');
    expect(existsSync(path.join(root, 'dist', 'public'))).toBe(false);
  });

  it('lang и head доходят до каждого документа (5)', async () => {
    const { root } = await site('site-shell', { head: '<meta name="x" content="1">', lang: 'ru' });
    const home = read(root, 'index.html');
    expect(home).toContain('<html lang="ru">');
    expect(home).toContain('<meta name="x" content="1">');
  });
});
