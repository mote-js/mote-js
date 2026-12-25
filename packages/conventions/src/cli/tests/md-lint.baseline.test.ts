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

/** Модули CLI: каждый из них сборка укладывает в один `dist/cli.js`, поэтому и проверка одна на все. */
function readCliModules(): string[] {
  const cliDir = path.resolve(fileURLToPath(import.meta.url), '../..');
  return fs
    .readdirSync(cliDir, { encoding: 'utf8', recursive: true })
    .filter((entry) => entry.endsWith('.ts') && !entry.includes(`${path.sep}tests${path.sep}`))
    .map((entry) => fs.readFileSync(path.resolve(cliDir, entry), 'utf8'));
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

describe('cli modules — self-run guard', () => {
  it('ни один модуль не запускает себя сам условием по главному модулю', () => {
    // Сборка укладывает модули CLI в один файл, и там `import.meta.main` отвечает не за модуль, а за весь
    // бандл: самостоятельный запуск `md-lint` превращался в лишние прогоны markdownlint на каждой команде,
    // причём до ESLint — то есть до того, как тот успевал поправить ограждение в README.
    const selfRun = /if\s*\(\s*import\.meta\.main\s*\)/u;
    for (const source of readCliModules()) {
      expect(source).not.toMatch(selfRun);
    }
  });
});
