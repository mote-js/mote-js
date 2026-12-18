import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { createStyleCollector, createStyleReader } from '../../src/vite/critical.js';
import { createScopeIndex } from '../../src/vite/styles.js';

/**
 * Critical CSS одного документа (7.4): что уезжает в `<head>` текстом, а на что браузер отправляют
 * отдельно. Коллектор — функция над переданным читателем, поэтому dev (диск), сборка (манифест) и тест
 * исполняют одни и те же три правила 7.4, а не три похожие реализации.
 */
const FIXTURES = fileURLToPath(new URL('./fixtures', import.meta.url));

describe('createStyleCollector', () => {
  it('без читателя все листы — ссылки, в порядке каскада', async () => {
    const collect = createStyleCollector();
    const head = await collect([
      { critical: false, file: 'src/pages/blog/layout.css', level: 'layout' },
      { critical: false, file: 'src/pages/blog/index.css', level: 'page' },
    ]);
    expect(head).toBe(
      '<link rel="stylesheet" href="/src/pages/blog/layout.css">\n' +
        '<link rel="stylesheet" href="/src/pages/blog/index.css">',
    );
  });

  it('листы `.critical.css` идут первыми, чтобы правило маршрута перекрывало их', async () => {
    const collect = createStyleCollector({ critical: ['src/index.critical.css'] });
    const head = await collect(['src/pages/blog/index.css']);
    const lines = head.split('\n');
    expect(lines[0]).toContain('src/index.critical.css');
    expect(lines[1]).toContain('src/pages/blog/index.css');
  });

  it('критический лист инлайнится, даже когда остальные — ссылки (7.4)', async () => {
    const collect = createStyleCollector({
      critical: ['src/index.critical.css'],
      inline: false,
      read: (file) => (file.endsWith('.critical.css') ? 'body{margin:0}' : null),
    });
    expect(await collect(['src/pages/blog/index.css'])).toBe(
      '<style>body{margin:0}</style>\n<link rel="stylesheet" href="/src/pages/blog/index.css">',
    );
  });

  it('лист, названный критическим и маршрутом, попадает один раз (7.4)', async () => {
    const collect = createStyleCollector({ critical: ['src/pages/blog/index.css'] });
    expect((await collect(['src/pages/blog/index.css'])).split('\n')).toHaveLength(1);
  });

  it('один лист, названный дважды, попадает один раз (7.4)', async () => {
    const collect = createStyleCollector({ critical: ['src/pages/blog/index.css'] });
    const head = await collect(['src/pages/blog/index.css', '/src/pages/blog/index.css']);
    expect(head.split('\n')).toHaveLength(1);
    // Ведущий слэш — форма url, а не другого файла (7.1).
    expect(head).toContain('href="/src/pages/blog/index.css"');
  });

  it('с читателем лист инлайнится текстом, а `</` внутри него экранируется', async () => {
    const collect = createStyleCollector({
      read: (file) => (file.endsWith('index.css') ? '.a{content:"</span>"}' : null),
    });
    const head = await collect(['src/pages/blog/index.css']);
    expect(head).toBe('<style>.a{content:"<\\/span>"}</style>');
  });

  it('`inline: false` оставляет ссылку там, где всё остальное инлайнится', async () => {
    const collect = createStyleCollector({ read: () => 'p{color:red}' });
    const head = await collect([{ file: 'src/pages/a.css' }, { file: 'src/pages/b.css', inline: false }]);
    expect(head).toBe('<style>p{color:red}</style>\n<link rel="stylesheet" href="/src/pages/b.css">');
  });

  it('критический лист без текста всё равно доезжает ссылкой', async () => {
    // `critical: true` просит инлайн, но если текста нет — пустой `<style>` хуже, чем `<link>` (7.4).
    const collect = createStyleCollector({ inline: false });
    const head = await collect([{ critical: true, file: 'src/pages/blog/index.css', level: 'page' }]);
    expect(head).toBe('<link rel="stylesheet" href="/src/pages/blog/index.css">');
  });

  it('url задаёт сборка, а не имя файла', async () => {
    const collect = createStyleCollector({ url: (file) => `/assets/${file.split('/').pop()}-7f2a.css` });
    const head = await collect(['src/pages/blog/index.css']);
    expect(head).toContain('href="/assets/index.css-7f2a.css"');
  });

  it('`tags` отдаёт листы для того, кто сам пишет документ', async () => {
    const collect = createStyleCollector({ read: () => 'p{color:red}' });
    const tags = await collect.tags(['src/pages/blog/index.css']);
    expect(tags).toEqual([
      { css: 'p{color:red}', file: 'src/pages/blog/index.css', inline: true, url: '/src/pages/blog/index.css' },
    ]);
  });

  it('`media` уходит в ссылку, когда лист не должен задерживать первый кадр', async () => {
    const collect = createStyleCollector();
    const head = await collect([{ file: 'src/pages/heavy.css', inline: false, media: 'print' }]);
    expect(head).toBe('<link rel="stylesheet" href="/src/pages/heavy.css" media="print">');
  });
});

describe('createStyleReader', () => {
  const scopes = createScopeIndex({ dirs: ['src/pages'], root: FIXTURES });
  const read = createStyleReader({ root: FIXTURES, scopes });

  it('читает с диска и скоупит тем же маркером, что и плагин', () => {
    const css = read('src/pages/blog/index.css') ?? '';
    const scope = scopes.of('src/pages/blog/index.css');
    expect(scope).not.toBeNull();
    expect(css).toContain(`.card[data-m-${scope}] {\n  padding: 1rem;\n}`);
    expect(css).toContain(`.card[data-m-${scope}] .title[data-m-${scope}]`);
    // `:global()` разворачивается и остаётся без маркера (7.3).
    expect(css).toContain('.dark .card {');
    expect(css).not.toContain('.dark[data-m-');
  });

  it('лист вне convention отдаётся как написан (7.2)', () => {
    expect(scopes.of('src/index.css')).toBeNull();
    // Форма пути — та, что отдаёт коллектор: относительная корню, а не абсолютная; `read` снимает ведущий слэш
    // как url-приставку, и абсолютный posix-путь превращается в несуществующий.
    const css = read('src/index.css') ?? '';
    expect(css).toContain('body {\n  margin: 0;');
    expect(css).not.toContain('[data-m-');
  });

  it('несуществующий файл — null, а не брошенное чтение запроса', () => {
    expect(read('src/pages/nope/index.css')).toBeNull();
  });
});
