import { describe, expect, it } from 'vitest';

import { generateComponentsModule, scanComponents } from '../../src/vite/components.js';

/**
 * Реестр компонентов, который читается из папок (1.8): тег — путь папки под `src/components`, а не строчка
 * в конфиге. Список в конфиге устаревает молча — удалённая папка продолжает значить «тег известен», — а
 * папка, которой нет на диске, не значит ничего.
 */
const FILES = [
  'src/components/blog-card/index.html',
  'src/components/blog-card/index.client.ts',
  'src/components/blog-card/index.critical.css',
  'src/components/my-card/index.html',
  'src/components/ui/button/index.html',
  'src/components/ui/button/index.client.ts',
  'src/components/ui/button/index.css',
  'src/components/ui/button/index.critical.css',
  'src/components/index.html',
  'src/pages/index.html',
];

describe('scanComponents', () => {
  it('тег — имя папки, вложенная папка складывается через дефис', () => {
    expect(scanComponents(FILES).map((c) => c.tag)).toEqual(['blog-card', 'my-card', 'ui-button']);
  });

  it('логика берётся только рядом с разметкой той же папки', () => {
    const found = Object.fromEntries(scanComponents(FILES).map((c) => [c.tag, c.logic]));
    expect(found['blog-card']).toBe('src/components/blog-card/index.client.ts');
    // Папка из одного html — компонент без состояния, и это норма, а не ошибка.
    expect(found['my-card']).toBeNull();
    expect(found['ui-button']).toBe('src/components/ui/button/index.client.ts');
  });

  it('лист страницы и корень папки компонентов компонентами не считаются', () => {
    expect(scanComponents(FILES).some((c) => c.template.includes('pages'))).toBe(false);
    // `src/components/index.html` — сама папка, тега у неё нет.
    expect(scanComponents(FILES).some((c) => c.template === 'src/components/index.html')).toBe(false);
  });

  it('лист берётся теми же именами, что и у страницы: сначала `index.css` (1.1, 7)', () => {
    const found = Object.fromEntries(scanComponents(FILES).map((c) => [c.tag, c.style]));
    expect(found['blog-card']).toBe('src/components/blog-card/index.critical.css');
    // `.critical` — тот же модуль, а не второй лист: рядом лежит и `index.css` (7.1).
    expect(found['ui-button']).toBe('src/components/ui/button/index.css');
    expect(found['my-card']).toBeNull();
  });

  it('чужая папка скан не трогает', () => {
    const found = scanComponents(FILES, { dir: 'app/widgets' });
    expect(found).toEqual([]);
  });

  it('один тег на два имени — первый, а не порядок диска', () => {
    const files = ['src/components/Card/index.html', 'src/components/card/index.html'];
    expect(scanComponents(files)).toHaveLength(1);
  });
});

describe('generateComponentsModule', () => {
  it('регистрирует папку как компонент и делает это статически', () => {
    const code = generateComponentsModule(scanComponents(FILES), { resolve: (file) => `/${file}` });
    expect(code).toContain("import { registerComponent, routeComponent } from '@mote-js/core';");
    // Импорт с меткой: голый `.html` для сборщика — документ, а не модуль (4, 8).
    expect(code).toContain("import markup0 from '/src/components/blog-card/index.html?mote-template';");
    expect(code).toContain("import logic0 from '/src/components/blog-card/index.client.ts';");
    expect(code).toContain('const logic1 = null;');
    expect(code).toContain('registerComponent("blog-card", routeComponent(markup0, logic0));');
    expect(code).toContain('registerComponent("ui-button", routeComponent(markup2, logic2));');
    // Отложенного реестра нет: тег должен быть известен до первого элемента (3).
    expect(code).not.toContain('import(');
  });

  it('пустая папка — пустой модуль, а не регистр с нулём', () => {
    const code = generateComponentsModule([]);
    expect(code.split('\n')).toHaveLength(2);
    expect(code).not.toContain('registerComponent');
  });

  it('лист блока импортируется рядом с его разметкой (7)', () => {
    const code = generateComponentsModule(scanComponents(FILES), { resolve: (file) => `/${file}` });
    expect(code).toContain("import '/src/components/blog-card/index.critical.css';");
    expect(code).toContain("import '/src/components/ui/button/index.css';");
    // У папки без листа ничего не импортируется, и голый `.css` не получает метки шаблона (4, 8).
    expect(code).not.toContain('my-card/index.css');
    expect(code).not.toContain('.css?');
  });

  it('`sheets: false` пишет реестр без css — так его читает сервер (7.4, 8)', () => {
    const code = generateComponentsModule(scanComponents(FILES), { resolve: (file) => `/${file}`, sheets: false });
    expect(code).not.toContain('.css');
    expect(code).toContain('registerComponent("ui-button"');
  });
});
