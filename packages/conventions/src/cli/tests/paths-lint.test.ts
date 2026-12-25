import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { lintModulePaths } from '../paths-lint.js';

/** Фикстура пишется один раз на сюиту: проходы только читают дерево и считают код возврата. */
let root = '';

/**
 * Прогон по фикстуре с собранным списком файлов и снятым логом.
 * @param files Относительные пути вместо обхода git.
 * @returns Код возврата стадии и строки, которые она напечатала в error.
 */
async function runCheck(files?: string[]): Promise<{ code: number; output: string }> {
  const lines: string[] = [];
  const spy = vi.spyOn(console, 'error').mockImplementation((message: unknown) => {
    lines.push(String(message));
    return undefined;
  });

  try {
    const code = await lintModulePaths({ directory: root, files });

    return { code, output: lines.join('\n') };
  } finally {
    spy.mockRestore();
  }
}

/** Пишет файл фикстуры относительно корня дерева. */
function write(relative: string, source: string): void {
  const file = path.join(root, relative);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, source, 'utf8');
}

beforeAll(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'conventions-paths-'));

  write('src/live.ts', 'export const live = 1;\n');
  // Запись `.js` из TypeScript-источника: файл лежит как `.ts`, и это не поломка.
  write('src/imports-live.ts', "import { live } from './live.js';\n\nexport { live };\n");
  // Каталог модуля: `./card` живёт как `./card/index.ts`.
  write('src/card/index.ts', 'export const card = 1;\n');
  write('src/imports-card.ts', "import { card } from './card';\n\nexport { card };\n");
  write('src/re-exports.ts', "export * from './live.js';\n");
  write('src/mocks-live.ts', "vi.mock('./live.js');\n");
  // Переезд фикстуры: глубина осталась от старого расположения, связи нет.
  write(
    'src/tests/fixtures/dead.ts',
    ['// комментарий не путь', "export * from '../../../../../src/live.js';", ''].join('\n'),
  );
  write('src/tests/fixtures/dead-mock.ts', "vi.mock('./nowhere.js');\n");
  // Класс ложных срабатываний, от которого отказались: путь в тексте, а не в коде.
  write(
    'src/prose.ts',
    [
      "// import('./ghost-comment.js') — узла-спецификатора нет",
      "const sample = `import ghost from './ghost-template.js';`;",
      "export { sample, live } from './live.js';",
      '',
    ].join('\n'),
  );
  // Каталог сборки и виртуальные модули: на диске их может не быть.
  write(
    'src/generated.ts',
    [
      "import { thing } from '../dist/thing.js';",
      "import raw from './data.json?raw';",
      '',
      'export { thing, raw };',
      '',
    ].join('\n'),
  );
});

afterAll(() => {
  fs.rmSync(root, { force: true, recursive: true });
});

describe('paths-lint — резолвятся ли спецификаторы модулей', () => {
  it('проходит по живым записям: `.js` из `.ts`, каталог с индексом, ре-экспорт, `vi.mock`', async () => {
    const { code, output } = await runCheck([
      'src/imports-live.ts',
      'src/imports-card.ts',
      'src/re-exports.ts',
      'src/mocks-live.ts',
    ]);

    expect(code).toBe(0);
    expect(output).toBe('');
  });

  it('краснит мёртвый спецификатор и называет файл со строкой', async () => {
    const { code, output } = await runCheck(['src/tests/fixtures/dead.ts']);

    expect(code).toBe(1);
    expect(output).toContain('src/tests/fixtures/dead.ts:2 ../../../../../src/live.js');
  });

  it('ловит ту же ошибку в `vi.mock` — фикстуры резолвятся и через него', async () => {
    const { code, output } = await runCheck(['src/tests/fixtures/dead-mock.ts']);

    expect(code).toBe(1);
    expect(output).toContain('src/tests/fixtures/dead-mock.ts:1 ./nowhere.js');
  });

  it('не видит путей в комментарии и в образце кода', async () => {
    const { code } = await runCheck(['src/prose.ts']);

    expect(code).toBe(0);
  });

  it('пропускает каталог сборки и спецификаторы с суффиксом', async () => {
    const { code } = await runCheck(['src/generated.ts']);

    expect(code).toBe(0);
  });

  it('без списка файлов обходит дерево сама', async () => {
    const { code, output } = await runCheck();

    expect(code).toBe(1);
    expect(output).toContain('src/tests/fixtures/dead.ts');
    expect(output).not.toContain('src/prose.ts');
    expect(output).not.toContain('src/generated.ts');
  });

  it('пустое дерево не краснит проход', async () => {
    const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'conventions-paths-empty-'));

    try {
      expect(await lintModulePaths({ directory: empty })).toBe(0);
    } finally {
      fs.rmSync(empty, { force: true, recursive: true });
    }
  });
});
