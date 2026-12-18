import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { isMoteError } from '../../src/err-code/index.js';
import { motePlugin } from '../../src/vite/index.js';
import { scopeAttribute } from '../../src/vite/styles.js';

type IdHook = (this: unknown, id: string, importer?: string, hook?: unknown) => null | string;

type MoteApi = {
  attachedCss: () => string[];
  criticalCss: () => string[];
  globalCss: () => string[];
  routesSource: (variant?: 'client' | 'server') => string;
  scopedCss: (code: string, file: string) => string;
  styleScope: (file: string) => null | string;
  stylesSource: () => string;
};

type Transform = (this: unknown, code: string, id: string) => null | { code: string; map: null };

/**
 * Стили внутри плагина (7): один маркер попадает и в селекторы листа, и в разметку модуля, и только там,
 * где convention его узнаёт. Плагин стоит до `vite:css`, поэтому его выход — обычный CSS, который потом
 * проходит postcss-плагины проекта (7.3).
 */
const FIXTURES = fileURLToPath(new URL('./fixtures', import.meta.url));

const MARK = /data-m-([0-9a-z]{6})/;

const asPlugin = (options: Parameters<typeof motePlugin>[0] = {}) => {
  const plugin = motePlugin({ root: FIXTURES, typecheck: false, ...options });
  const api = plugin.api as { mote: MoteApi };
  return {
    attachedCss: api.mote.attachedCss,
    criticalCss: api.mote.criticalCss,
    globalCss: api.mote.globalCss,
    load: plugin.load as unknown as IdHook,
    plugin,
    resolveId: plugin.resolveId as unknown as IdHook,
    routesSource: api.mote.routesSource,
    scopedCss: api.mote.scopedCss,
    styleScope: api.mote.styleScope,
    stylesSource: api.mote.stylesSource,
    transform: plugin.transform as unknown as Transform,
  };
};

const file = (...parts: string[]): string => path.join(FIXTURES, ...parts);

/**
 * Разметка описателя: модуль сериализует её в json, и кавычки маркера выходят оттуда экранированными,
 * поэтому сравнивается текст разметки, а не текст модуля (7).
 */
const markupOf = (code: string): string =>
  (JSON.parse(code.slice(code.indexOf('{'), code.lastIndexOf('}') + 1)) as { source: string }).source;

describe('transform листа', () => {
  it('лист модуля получает маркер своей папки', () => {
    const { transform } = asPlugin();
    const out = transform.call({}, '.card { color: blue; }', file('src/pages/blog/index.css'));
    const scope = out?.code.match(MARK)?.[1];
    expect(scope).toBeTruthy();
    expect(out?.code).toBe(`.card[data-m-${scope}] { color: blue; }`);
  });

  it('маркер селектора совпадает с маркером шаблона той же папки', () => {
    const { transform } = asPlugin();
    const css = transform.call({}, '.card { color: blue; }', file('src/pages/blog/index.css'))?.code ?? '';
    const html = transform.call({}, '<section class="card">x</section>', file('src/pages/blog/index.html'))?.code ?? '';
    expect(css.match(MARK)?.[1]).toBe(html.match(MARK)?.[1]);
  });

  it('глобальный лист проекта не трогается (7.2)', () => {
    const { transform } = asPlugin();
    expect(transform.call({}, 'body { margin: 0; }', file('src/index.css'))).toBeNull();
  });

  it('лист, названный глобальным, не скоупится даже под папкой страниц (7.2)', () => {
    const { styleScope } = asPlugin();
    expect(styleScope(file('src/global.css'))).toBeNull();
    expect(styleScope(file('src/pages/layout.global.css'))).toBeNull();
  });

  it('лэйаут скоупится своей папкой на общих основаниях (4, 7.2)', () => {
    const { styleScope } = asPlugin();
    // Ни корень папки страниц, ни обёртка над ней не выпадает из правила: лист стиляет свою разметку (7.1).
    expect(styleScope(file('src/pages/layout.css'))).toBe(styleScope(file('src/pages/layout.html')));
    expect(styleScope(file('src/pages/blog/layout.css'))).toBe(styleScope(file('src/pages/blog/layout.html')));
    expect(styleScope(file('src/pages/layout.css'))).not.toBe(styleScope(file('src/pages/blog/layout.css')));
  });

  it('лист `.critical.css` получает маркер своей папки, как обычный лист (7.1)', () => {
    const { styleScope } = asPlugin();
    expect(styleScope(file('src/pages/blog/index.critical.css'))).toBe(styleScope(file('src/pages/blog/index.html')));
  });

  it('лист модуля с запросом — тот же файл', () => {
    const { transform } = asPlugin();
    const plain = transform.call({}, '.a{}', file('src/pages/blog/index.css'))?.code;
    expect(transform.call({}, '.a{}', `${file('src/pages/blog/index.css')}?used`)).toEqual({ code: plain, map: null });
    expect(transform.call({}, '.a{}', `${file('src/pages/blog/index.css')}?direct`)).toEqual({
      code: plain,
      map: null,
    });
  });

  it('битый лист отдаёт E_CSS_SYNTAX с именем файла (7.3)', () => {
    const { transform } = asPlugin();
    let code = 'нет броска';
    try {
      transform.call({}, '.a { color:', file('src/pages/blog/index.css'));
    } catch (err) {
      code = isMoteError(err) ? err.code : `не MoteError: ${String(err)}`;
    }
    expect(code).toBe('E_CSS_SYNTAX');
  });
});

describe('маркер в разметке', () => {
  it('каждый созданный компонентом элемент получает атрибут', () => {
    const { transform } = asPlugin();
    const out = markupOf(
      transform.call({}, '<section><p>a</p><p>b</p></section>', file('src/pages/blog/index.html'))?.code ?? '',
    );
    const scope = out.match(MARK)?.[1];
    expect(out).toBe(
      `<section data-m-${scope}="${scope}"><p data-m-${scope}="${scope}">a</p><p data-m-${scope}="${scope}">b</p></section>`,
    );
  });

  it('служебные теги документа маркера не получают (7.1)', () => {
    const { transform } = asPlugin();
    const out = markupOf(
      transform.call(
        {},
        '<html><head><title>x</title></head><body><p>a</p></body></html>',
        file('src/pages/blog/index.html'),
      )?.code ?? '',
    );
    expect(out).toContain('<html>');
    expect(out).toContain('<body>');
    expect(out).toContain('<title>');
    expect(out).toMatch(/<p data-m-[0-9a-z]{6}="[0-9a-z]{6}">a<\/p>/);
  });

  it('текст между элементами не сдвигается, `{}` целы', () => {
    const { transform } = asPlugin();
    const out = transform.call({}, '<p>Привет, {name}!</p>', file('src/pages/blog/index.html'))?.code ?? '';
    expect(out).toContain('>Привет, {name}!</p>');
  });

  it('диагностика указывает на строку автора, без маркера в кадре', () => {
    const { transform } = asPlugin();
    const source = '<p>нормально</p>\n<div m-foo>x</div>';
    try {
      transform.call({}, source, file('src/pages/blog/index.html'));
      throw new Error('ожидался бросок на неизвестный атрибут');
    } catch (err) {
      expect(isMoteError(err)).toBe(true);
      const { loc } = err as { loc?: { column: number; line: number } };
      expect(loc?.line).toBe(2);
      // Колонка считается по написанному тексту: `<div m-foo>` начинается с 1, `m-foo` — с 6.
      expect(loc?.column).toBe(6);
      expect((err as { frame?: string }).frame).not.toContain('data-m-');
    }
  });
});

describe('настройки', () => {
  it('`styles: false` оставляет и лист, и разметку нетронутыми, и убирает читателя', () => {
    const { styleScope, stylesSource, transform } = asPlugin({ styles: false });
    expect(transform.call({}, '.a{}', file('src/pages/blog/index.css'))).toBeNull();
    const out = transform.call({}, '<p>a</p>', file('src/pages/blog/index.html'))?.code ?? '';
    expect(out).not.toContain('data-m-');
    expect(styleScope('src/pages/blog/index.css')).toBeNull();
    expect(stylesSource()).toContain('read: undefined');
  });

  it('`styleDirs` решает, чьи листы скоупятся', () => {
    const { transform } = asPlugin({ styleDirs: ['shop'] });
    expect(transform.call({}, '.a{}', file('src/pages/blog/index.css'))).toBeNull();
    expect(transform.call({}, '.a{}', file('shop/index.css'))).not.toBeNull();
    // Список папок не отменяет имени: названный глобальным лист глобален и внутри папки скоупа (7.2).
    expect(transform.call({}, '.a{}', file('shop/global.css'))).toBeNull();
  });

  it('`scopedCss` отдаёт тот же текст, что и transform', () => {
    const { scopedCss, transform } = asPlugin();
    const viaTransform = transform.call({}, '.a{}', file('src/pages/blog/index.css'))?.code;
    expect(scopedCss('.a{}', 'src/pages/blog/index.css')).toBe(viaTransform);
    // Имена различаются (абсолютный id и путь от корня), а маркер один.
    expect(scopedCss('.a{}', file('src/pages/blog/index.css'))).toBe(viaTransform);
  });
});

describe('mote:styles', () => {
  const stub = {
    warn() {
      // Предупреждения плагина тест не слушает: им нечего утверждать о том, что здесь проверяется.
    },
  };

  it('виртуальный модуль резолвится и грузится', () => {
    const { load, resolveId } = asPlugin();
    const id = resolveId.call(stub, 'mote:styles');
    expect(id).toBe('\0mote:styles');
    expect(load.call(stub, id ?? '')).toContain('createStyleCollector');
  });

  it('источник знает корень, папки скоупа и листы, которые носит каждый документ', () => {
    const source = asPlugin().stylesSource();
    expect(source).toContain(`createScopeIndex({ root: "${FIXTURES.replaceAll('\\', '/')}", dirs: ["src"] }`);
    // Имя решает и глобальность, и доставку: в список попадают и `*.global.css`, и `*.critical.css` (7.2, 7.4).
    expect(source).toContain('critical: ["src/global.css","src/index.critical.css"]');
    expect(source).toContain('export default styles;');
  });

  it('лист вне папок скоупа не получает маркера от api', () => {
    const { scopedCss, styleScope } = asPlugin();
    expect(styleScope('src/index.css')).toBeNull();
    expect(scopedCss('body{}', 'src/index.css')).toBe('body{}');
    expect(scopeAttribute(styleScope('src/pages/blog/index.css') ?? '')).toMatch(/^data-m-[0-9a-z]{6}$/);
  });
});

describe('листы, которые носит каждый документ', () => {
  it('имя собирает список: и `global`, и `critical` (7.2, 7.4)', () => {
    const { attachedCss, criticalCss, globalCss } = asPlugin();
    expect(globalCss()).toEqual(['src/global.css']);
    expect(criticalCss()).toEqual(['src/index.critical.css']);
    expect(attachedCss()).toEqual(['src/global.css', 'src/index.critical.css']);
  });

  it('клиентская таблица импортирует их, серверная только называет (7.4, 8)', () => {
    const { routesSource } = asPlugin();
    const client = routesSource();
    expect(client.indexOf("import '/src/global.css';")).toBeLessThan(client.indexOf('export const routes'));
    expect(client).toContain("import '/src/index.critical.css';");
    const server = routesSource('server');
    expect(server).not.toContain("import '/src/global.css';");
    // Серверу нужно имя листа, чтобы написать `<head>`; сам файл собирает браузер (6, 7.4).
    expect(server).toContain('style: "/src/pages/blog/index.css"');
  });

  it('`styles: false` не скоупит, но имя всё равно собирает (7.2, 7.4)', () => {
    const { attachedCss, stylesSource } = asPlugin({ styles: false });
    expect(attachedCss()).toEqual(['src/global.css', 'src/index.critical.css']);
    expect(stylesSource()).toContain('read: undefined');
    expect(stylesSource()).toContain('critical: ["src/global.css","src/index.critical.css"]');
  });
});
