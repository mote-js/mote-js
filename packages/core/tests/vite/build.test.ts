import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';

import { isMoteError } from '../../src/err-code/index.js';
import { buildConfigs, buildStyles, readManifest } from '../../src/vite/build.js';

// Манифест в той форме, что пишет Vite 8: ключ — posix-путь модуля, значения — `file`, `css`, `isEntry`.
const MANIFEST = {
  'src/index.ts': {
    css: ['assets/index-Buy5xzuW.css'],
    dynamicImports: ['src/pages/blog/index.html'],
    file: 'assets/index-DgCgVfaL.js',
    isEntry: true,
    src: 'src/index.ts',
  },
  'src/pages/blog/index.css?used': {
    file: 'assets/blog-WyNmcS4D.css',
    src: 'src/pages/blog/index.css',
  },
  'src/pages/blog/index.html': {
    css: ['assets/blog-WyNmcS4D.css'],
    file: 'assets/blog-Cx6j78kv.js',
    isDynamicEntry: true,
    src: 'src/pages/blog/index.html',
  },
};

/**
 * Сборка (8): два прогона и манифест, который объясняет серверу, во что превратились имена автора.
 *
 * Настоящий `vite build` здесь не запускается — он один, в tmp/verify-build.mjs, потому что на нём держится
 * критерий «`npm run build` создаёт `dist/client` и `dist/server`». Тут проверяется то, что можно разобрать без
 * рантайма: форму конфигов и чтение манифеста, записанного руками в той форме, что пишет Vite.
 */
// Подпапка `tmp/build` своя: параллельный `dev.test.ts` чистит `tmp` целиком и стёр бы эти проекты на середине прогона.
const TMP = fileURLToPath(new URL('./tmp/build', import.meta.url));

/** Проект целиком: вход клиента, вход сервера, страница с листом (1.1). */
function appFiles(): Record<string, string> {
  return {
    'src/index.server.ts': 'export {};\n',
    'src/index.ts': 'export {};\n',
    'src/pages/index.css': 'h1 { color: #b63; }\n',
    'src/pages/index.html': '<h1>главная</h1>\n',
  };
}

function bundle(files: Record<string, string> = {}): string {
  const dir = path.join(TMP, 'bundle');
  rmSync(dir, { force: true, recursive: true });
  const all: Record<string, string> = { '.vite/manifest.json': JSON.stringify(MANIFEST), ...files };
  for (const [file, text] of Object.entries(all)) {
    const at = path.join(dir, file);
    mkdirSync(path.dirname(at), { recursive: true });
    writeFileSync(at, text, 'utf8');
  }
  return dir;
}

function project(name: string, files: Record<string, string>): string {
  const root = path.join(TMP, name);
  rmSync(root, { force: true, recursive: true });
  for (const [file, text] of Object.entries(files)) {
    const at = path.join(root, file);
    mkdirSync(path.dirname(at), { recursive: true });
    writeFileSync(at, text, 'utf8');
  }
  return root;
}

afterAll(() => {
  rmSync(TMP, { force: true, recursive: true });
});

describe('конфиги двух прогонов', () => {
  it('клиент строится от входа, в dist/client, с манифестом (8)', () => {
    const root = project('build-config', appFiles());
    const passes = buildConfigs({ root });
    expect(passes.client.root).toBe(root);
    expect(passes.client.configFile).toBe(false);
    expect(passes.client.appType).toBe('custom');
    expect(passes.client.plugins).toHaveLength(1);
    expect(passes.clientDir).toBe(path.join(root, 'dist', 'client'));
    expect(passes.client.build?.outDir).toBe(passes.clientDir);
    expect(passes.client.build?.manifest).toBe(true);
    // eslint-disable-next-line @typescript-eslint/no-deprecated -- the config is written under the alias every supported Vite reads (8).
    expect(passes.client.build?.rollupOptions?.input).toBe(path.join(root, 'src', 'index.ts'));
  });

  it('сервер строится от index.server.ts и не копирует public (8)', () => {
    const root = project('build-server', appFiles());
    const passes = buildConfigs({ root });
    expect(passes.serverDir).toBe(path.join(root, 'dist', 'server'));
    expect(passes.server?.build?.outDir).toBe(passes.serverDir);
    expect(passes.server?.build?.ssr).toBe(path.join(root, 'src', 'index.server.ts'));
    expect(passes.server?.build?.copyPublicDir).toBe(false);
    // Один экземпляр плагина на прогон: кэш собранного клиента не должен попасть в серверный бандл (8).
    expect(passes.server?.plugins).not.toBe(passes.client.plugins);
  });

  it('ssg ничего не меняет в прогонах: экспорт — третье действие после них (8)', () => {
    const root = project('build-ssg', appFiles());
    const plain = buildConfigs({ root });
    const asked = buildConfigs({ root, ssg: true });
    // Ни один из прогонов не получает чужих ключей: документы пишутся из исходников, а не из бандля (8).
    expect(asked.client.build).toEqual(plain.client.build);
    expect(asked.server?.build).toEqual(plain.server?.build);
    expect(asked.clientDir).toBe(plain.clientDir);
    expect(asked.serverDir).toBe(plain.serverDir);
  });

  it('серверный вход отсутствует — E_SERVER_ENTRY_MISSING называет файл (8)', () => {
    const root = project('build-noserver', { 'src/index.ts': 'export {};\n' });
    let code = 'нет броска';
    try {
      buildConfigs({ root });
    } catch (error) {
      code = isMoteError(error) ? error.code : `не MoteError: ${String(error)}`;
      if (isMoteError(error)) {
        expect(error.details?.path).toBe('src/index.server.ts');
      }
    }
    expect(code).toBe('E_SERVER_ENTRY_MISSING');
  });

  it('serverEntry: false убирает второй прогон, entry: false — вход клиента (8)', () => {
    const root = project('build-half', appFiles());
    const passes = buildConfigs({ entry: false, root, serverEntry: false });
    expect(passes.server).toBeNull();
    expect(passes.serverDir).toBeNull();
    // eslint-disable-next-line @typescript-eslint/no-deprecated -- the same alias as above (8).
    expect(passes.client.build?.rollupOptions?.input).toBeUndefined();
  });

  it('ключи проекта дополняют, а не заменяют прогон (8)', () => {
    const root = project('build-extra', appFiles());
    const passes = buildConfigs({
      base: '/app/',
      client: { build: { sourcemap: true }, logLevel: 'silent' },
      config: { build: { minify: false } },
      outDir: 'build',
      root,
    });
    expect(passes.clientDir).toBe(path.join(root, 'build', 'client'));
    expect(passes.client.base).toBe('/app/');
    expect(passes.client.build?.minify).toBe(false);
    expect(passes.client.build?.sourcemap).toBe(true);
    // `build` сливается по ключам, поэтому outDir и манифест остаются нашими (8).
    expect(passes.client.build?.outDir).toBe(passes.clientDir);
    expect(passes.client.build?.manifest).toBe(true);
    expect(passes.client.logLevel).toBe('silent');
    expect(passes.server?.build?.minify).toBe(false);
    expect(passes.server?.build?.sourcemap).toBeUndefined();
  });
});

describe('манифест собранного клиента', () => {
  it('вход и его лист находятся по имени модуля (8)', () => {
    const manifest = readManifest(bundle(), { base: '/' });
    expect(manifest.entry).toBe('/assets/index-DgCgVfaL.js');
    expect(manifest.entryCss).toEqual(['/assets/index-Buy5xzuW.css']);
    expect(manifest.dir).toContain('bundle');
  });

  it('base подставляется в каждую ссылку (8)', () => {
    const manifest = readManifest(bundle(), { base: '/app' });
    expect(manifest.entry).toBe('/app/assets/index-DgCgVfaL.js');
    expect(manifest.entryCss).toEqual(['/app/assets/index-Buy5xzuW.css']);
  });

  it('модуль знает свой чанк и свои листы, запрос в ключе игнорируется (8)', () => {
    const manifest = readManifest(bundle());
    const page = manifest.chunk('src/pages/blog/index.html');
    expect(page.js).toEqual(['/assets/blog-Cx6j78kv.js']);
    expect(page.css).toEqual(['/assets/blog-WyNmcS4D.css']);
    expect(page.url).toBeNull();
    // `/src/…` из таблицы и `?used` из манифеста — один и тот же файл автора (8).
    expect(manifest.chunk('/src/pages/blog/index.css').url).toBe('/assets/blog-WyNmcS4D.css');
    expect(manifest.chunk('src/pages/nothing/index.html').js).toEqual([]);
  });

  it('список url цепочки начинается с входа и не повторяется (8)', () => {
    const manifest = readManifest(bundle());
    const urls = manifest.urls(['src/pages/blog/index.html', 'src/pages/blog/index.css']);
    expect(urls.js).toEqual(['/assets/index-DgCgVfaL.js', '/assets/blog-Cx6j78kv.js']);
    expect(urls.css).toEqual(['/assets/index-Buy5xzuW.css', '/assets/blog-WyNmcS4D.css']);
  });

  it('текст собранного листа читается из бандла (7.4)', () => {
    const dir = bundle({ 'assets/blog-WyNmcS4D.css': '.card[data-m-abc123]{color:blue}' });
    const manifest = readManifest(dir);
    expect(manifest.text('/assets/blog-WyNmcS4D.css')).toBe('.card[data-m-abc123]{color:blue}');
    expect(manifest.text('assets/blog-WyNmcS4D.css')).toBe('.card[data-m-abc123]{color:blue}');
    expect(manifest.text('/assets/нет.css')).toBeNull();
  });

  it('сборки без манифеста хватает на пустой ответ (8)', () => {
    const dir = path.join(TMP, 'no-manifest');
    rmSync(dir, { force: true, recursive: true });
    mkdirSync(dir, { recursive: true });
    const manifest = readManifest(dir);
    expect(manifest.entry).toBeNull();
    expect(manifest.entryCss).toEqual([]);
    expect(manifest.urls(['src/pages/blog/index.html'])).toEqual({ css: [], js: [] });
  });
});

describe('head собранного документа', () => {
  const ENTRY_CSS = '.card[data-m-abc123]{color:blue}';
  const PAGE_CSS = 'h1[data-m-abc123]{margin:0}';

  it('лист входа инлайнится, лист маршрута ссылается (7.4, 8)', async () => {
    const dir = bundle({
      'assets/blog-WyNmcS4D.css': PAGE_CSS,
      'assets/index-Buy5xzuW.css': ENTRY_CSS,
    });
    const head = await buildStyles(readManifest(dir))(['src/pages/blog/index.css']);
    expect(head).toContain(`<style>${ENTRY_CSS}</style>`);
    expect(head).toContain('<link rel="stylesheet" href="/assets/blog-WyNmcS4D.css">');
    // Один лист — один тег: маркер входа уже в <head>, и повтор был бы вторым порядком каскада (8).
    expect(head.match(/index-Buy5xzuW/g)).toBeNull();
    expect(head.split('<style>').length - 1).toBe(1);
  });

  it('критический лист маршрута инлайнится текстом из бандла (7.4)', async () => {
    const dir = bundle({
      'assets/blog-WyNmcS4D.css': PAGE_CSS,
      'assets/index-Buy5xzuW.css': ENTRY_CSS,
    });
    // Так выглядит лист, который уровень вернул из `renderRoute`: файл и флаг `critical` (5, 7.4).
    const head = await buildStyles(readManifest(dir))([
      { critical: true, file: 'src/pages/blog/index.css', level: 'page:/blog' },
    ]);
    expect(head).toContain(`<style>${ENTRY_CSS}</style>`);
    expect(head).toContain(`<style>${PAGE_CSS}</style>`);
  });

  it('лист, влитый в чанк входа, не получает второй ссылки (8)', async () => {
    const dir = bundle({ 'assets/index-Buy5xzuW.css': ENTRY_CSS });
    const head = await buildStyles(readManifest(dir))(['src/index.css']);
    expect(head).toBe(`<style>${ENTRY_CSS}</style>`);
  });

  it('inline: false оставляет оба листа ссылками (8)', async () => {
    const dir = bundle({
      'assets/blog-WyNmcS4D.css': PAGE_CSS,
      'assets/index-Buy5xzuW.css': ENTRY_CSS,
    });
    const head = await buildStyles(readManifest(dir), { inline: false })([]);
    expect(head).toBe('<link rel="stylesheet" href="/assets/index-Buy5xzuW.css">');
  });

  it('tags отдаёт те же листы по структуре (7.4)', async () => {
    const dir = bundle({ 'assets/index-Buy5xzuW.css': ENTRY_CSS });
    const tags = await buildStyles(readManifest(dir)).tags(['src/pages/blog/index.css']);
    expect(tags.map((tag) => tag.url)).toEqual(['/assets/index-Buy5xzuW.css', '/assets/blog-WyNmcS4D.css']);
    expect(tags[1]?.css).toBeNull();
  });
});
