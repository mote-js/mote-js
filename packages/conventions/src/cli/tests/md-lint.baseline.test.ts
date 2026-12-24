import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import jsoncParse from 'markdownlint-cli2/parsers/jsonc';
import { describe, expect, it } from 'vitest';

/** Те поля базлайна, что читают тесты: остальное — `config` правил, его проверяет сам markdownlint. */
type MarkdownlintBaseline = {
  gitignore?: boolean | string;
  ignores?: string[];
};

/** Папки, которые рождает сборка: их исключает `gitignore`, держать их в `ignores` — второе место правды. */
const GENERATED_FOLDERS = ['build', 'dist', 'node_modules', 'tmp'];

/** Читает тот же файл, который `conventions md-lint` передаёт как `--config`, — тест не копирует базлайн. */
function readBaseline(): MarkdownlintBaseline {
  const baselinePath = path.resolve(fileURLToPath(import.meta.url), '../../../../markdownlint.jsonc');
  return jsoncParse(fs.readFileSync(baselinePath, 'utf8')) as MarkdownlintBaseline;
}

describe('markdownlint.jsonc — ignore layer', () => {
  it('читает `.gitignore` — тот же источник игнора, что и ESLint-стек', () => {
    expect(readBaseline().gitignore).toBe(true);
  });

  it('не дублирует сгенерированные папки в `ignores`', () => {
    for (const glob of readBaseline().ignores ?? []) {
      for (const folder of GENERATED_FOLDERS) {
        expect(glob).not.toContain(folder);
      }
    }
  });
});
