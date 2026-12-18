import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';

import { parseTemplate } from '../../src/template/parse.js';
import {
  disposeTypecheck,
  invalidateTypecheck,
  resolveLogicFile,
  toVirtualPath,
  typecheckTemplate,
} from '../../src/vite/typecheck.js';

import type { TemplateDiagnostic } from '../../src/template/parse.js';
import type { TypecheckOptions } from '../../src/vite/typecheck.js';

/**
 * Проверка идёт по фикстурам, а не по строкам шаблона: виртуальный файл читается через tsconfig
 * папки `fixtures`, поэтому Language Service работает с настоящими путями. `cwd` один на весь прогон —
 * так же делает dev-сервер, где корень проекта не меняется.
 */
const FIXTURES = fileURLToPath(new URL('./fixtures', import.meta.url));

const CARD = path.join(FIXTURES, 'card', 'index.client.ts').replaceAll('\\', '/');
const PROJECT = path.join(FIXTURES, 'tsconfig.json');

const htmlPath = (folder: string) => path.join(FIXTURES, folder, 'index.html');

function check(folder: string, options: Omit<Partial<TypecheckOptions>, 'file'> = {}) {
  const file = htmlPath(folder);
  const source = readFileSync(file, 'utf8');
  const parsed = parseTemplate(source, { file });
  const result = typecheckTemplate(parsed, { cwd: FIXTURES, file, project: PROJECT, ...options });
  /** Текст диагностики так, как он написан в `.html`. */
  const textOf = (d: TemplateDiagnostic) => source.slice(d.start, d.end);
  const about = (fragment: string) => result.diagnostics.filter((d) => textOf(d).includes(fragment));
  return { about, parsed, result, source, textOf };
}

afterAll(() => {
  disposeTypecheck();
});

describe('область видимости берётся из соседнего файла', () => {
  it('шаблон без ошибок не даёт диагностик', () => {
    const { parsed, result } = check('recipe');
    expect(parsed.diagnostics).toEqual([]);
    expect(result.skipped).toBeNull();
    expect(result.diagnostics).toEqual([]);
  });

  it('виртуальный файл лежит рядом с шаблоном', () => {
    const { result } = check('recipe');
    const file = htmlPath('recipe').replaceAll('\\', '/');
    expect(result.virtualFile).toBe(toVirtualPath(file));
    expect(result.virtualFile?.endsWith('index.html.mote.ts')).toBe(true);
  });

  it('поток управления шаблона становится потоком TypeScript', () => {
    const { result } = check('recipe');
    const generated = result.source ?? '';
    expect(generated).toContain(`import __component from './index.client';`);
    expect(generated).toMatch(/declare const author: __Scope\["author"\];/);
    expect(generated).toMatch(/if \(\nauthor\n\) \{/);
    expect(generated).toMatch(/for \(const \[step, index\] of __iter\(\nsteps\n\)\) \{/);
    // Значение `m-key` — выражение: в генератор оно попадает ровно тем, что написано в шаблоне.
    expect(generated).toContain('step.id');
  });

  it('сужение из m-if гасит ложные ошибки про null', () => {
    // `{author.name}` стоит рядом с `m-if="author"`; без зеркалирования был бы TS18047.
    const { result } = check('recipe');
    expect(result.diagnostics.filter((d) => d.tsCode === 18047)).toEqual([]);
  });
});

describe('ошибки выражений возвращаются в .html', () => {
  const broken = check('broken');

  it('структурно шаблон корректен — виноваты типы', () => {
    expect(broken.parsed.diagnostics).toEqual([]);
    expect(broken.result.diagnostics.length).toBeGreaterThan(0);
  });

  it('каждая диагностика помечена как типовая', () => {
    expect(broken.result.diagnostics.every((d) => d.source === 'typescript')).toBe(true);
    expect(broken.result.diagnostics.every((d) => d.code === 'E_TEMPLATE_TYPE_ERROR')).toBe(true);
  });

  it('чтение из nullable помечено на имени, а не на всём выражении', () => {
    expect(broken.about('author').some((d) => d.tsCode === 18047)).toBe(true);
    expect(broken.about('author').map(broken.textOf)).toContain('author');
  });

  it('несуществующее свойство найдено по своему имени', () => {
    const hit = broken.about('nonexistent').find((d) => d.tsCode === 2339);
    expect(hit ? broken.textOf(hit) : null).toBe('nonexistent');
  });

  it('неизвестное имя в выражении — TS2304', () => {
    expect(broken.about('nonsense').some((d) => d.tsCode === 2304)).toBe(true);
  });

  it('источник m-for проверяется на перебираемость', () => {
    expect(broken.about('total').length).toBeGreaterThan(0);
    // Сам алиас при этом не считается ошибочным: ложных срабатываний на `step.text` нет.
    expect(broken.about('step.text')).toEqual([]);
  });

  it('синтаксическая ошибка внутри {} не теряется', () => {
    // `+` — конец выражения `total +`; TS жалуется на закрытую нами скобку, а не на написанное.
    expect(broken.result.diagnostics.some((d) => broken.textOf(d) === '+')).toBe(true);
  });

  it('m-key указывает на написанное имя', () => {
    // Без переписывания значения: позиция ошибки берётся из смещений `step.missing` как они есть.
    const missing = broken.about('missing');
    expect(missing.length).toBeGreaterThan(0);
    expect(missing.map(broken.textOf)).toContain('missing');
  });

  it('позиции не выходят за пределы шаблона', () => {
    for (const d of broken.result.diagnostics) {
      expect(d.start).toBeGreaterThanOrEqual(0);
      expect(d.end).toBeLessThanOrEqual(broken.source.length);
      expect(d.file).toBe(broken.parsed.file);
    }
  });

  it('повторный прогон из кэша даёт те же позиции', () => {
    const again = check('broken');
    const shape = (list: TemplateDiagnostic[]) => list.map((d) => [d.tsCode ?? d.code, d.start, d.end]);
    expect(shape(again.result.diagnostics)).toEqual(shape(broken.result.diagnostics));
  });

  it('изменение логики сбрасывает кэш области видимости', () => {
    const logic = resolveLogicFile(htmlPath('broken').replaceAll('\\', '/'));
    expect(logic?.endsWith('index.client.ts')).toBe(true);
    invalidateTypecheck(logic ?? undefined);
    const after = check('broken');
    expect(after.result.diagnostics.map((d) => d.tsCode)).toEqual(broken.result.diagnostics.map((d) => d.tsCode));
  });
});

describe('атрибуты компонента сверяются с его пропсами', () => {
  const shop = check('shop', { components: { 'recipe-card': CARD } });

  it('лишнее имя находится, пропсы — нет', () => {
    const attrs = shop.result.diagnostics.filter((d) => d.code === 'E_UNKNOWN_ATTRIBUTE');
    expect(attrs).toHaveLength(1);
    expect(attrs[0] ? shop.textOf(attrs[0]) : null).toBe('typo-thing="1"');
  });

  it('kebab-case и camelCase пропса равноправны', () => {
    expect(shop.result.diagnostics.some((d) => shop.textOf(d).includes('is-primary'))).toBe(false);
    expect(shop.result.diagnostics.some((d) => shop.textOf(d).includes('isPrimary'))).toBe(false);
  });

  it('без реестра компонентов проверка молчит', () => {
    const bare = check('shop');
    expect(bare.result.skipped).toBe('no-expressions');
    expect(bare.result.diagnostics).toEqual([]);
  });
});

describe('поиск соседней логики и причины пропуска', () => {
  it('index.client.ts находится рядом с шаблоном', () => {
    expect(resolveLogicFile(htmlPath('recipe').replaceAll('\\', '/'))?.endsWith('index.client.ts')).toBe(true);
  });

  it('layout сверяется со своей логикой, а не с соседним index (4)', () => {
    const file = path.join(FIXTURES, 'pairing', 'layout.html').replaceAll('\\', '/');
    expect(resolveLogicFile(file)?.endsWith('layout.client.ts')).toBe(true);

    const source = readFileSync(file, 'utf8');
    const parsed = parseTemplate(source, { file });
    const result = typecheckTemplate(parsed, { cwd: FIXTURES, file, project: PROJECT });
    const textOf = (d: TemplateDiagnostic) => source.slice(d.start, d.end);
    // `shout` и `lead` живут в `layout.client.ts`: раз они найдены, шаблон сверен именно с ним.
    expect(result.diagnostics.filter((d) => textOf(d) === 'shout' || textOf(d) === 'lead')).toEqual([]);
    // `unrelated` есть только у соседа по папке — он и должен быть назван ошибкой.
    expect(result.diagnostics.some((d) => textOf(d) === 'unrelated')).toBe(true);
  });

  it('у страницы без логики файла нет', () => {
    expect(resolveLogicFile(htmlPath('shop').replaceAll('\\', '/'))).toBeNull();
    expect(resolveLogicFile(htmlPath('free').replaceAll('\\', '/'))).toBeNull();
  });

  it('шаблон без выражений не проверяется, но и не роняется', () => {
    const { result } = check('shop');
    expect(result.skipped).toBe('no-expressions');
    expect(result.virtualFile).toBeNull();
  });

  it('шаблон с выражениями, но без логики пропускается по второй причине', () => {
    const { parsed, result } = check('free');
    expect(parsed.diagnostics).toEqual([]);
    expect(result.skipped).toBe('no-logic-file');
    expect(result.diagnostics).toEqual([]);
    expect(result.virtualFile).toBeNull();
  });
});
