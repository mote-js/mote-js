import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { createLogger } from './helpers/log.js';

import type * as ts from 'typescript';

/** Найденная несостыковка: файл от корня репозитория, строка и сам спецификатор. */
type BrokenSpecifier = {
  file: string;
  line: number;
  specifier: string;
};

/** Каталог репозитория и — для сюит и обходов без git — явный список файлов. */
type LintPathsOptions = {
  directory: string;
  files?: string[];
};

/** Относительный спецификатор и его смещение в тексте файла. */
type SpecifierRef = {
  position: number;
  specifier: string;
};

const CODE_FILE = /\.[cm]?[jt]sx?$/u;

/** Каталог сборки: импорта в него на чистой копии нет, и это норма, а не поломка. */
const GENERATED_DIR = /(?:^|[\\/])(?:build|coverage|dist|node_modules|out|site|tmp)(?:[\\/]|$)/u;

/** Глоб, шаблон или виртуальный модуль: на диске такой пути искать нечего. */
const NOT_A_FILE_PATH = /[$*?#]/u;

/** Модули, которые резолвятся по расширению: `ts`-канал плюс соседние форматы. */
const RESOLVE_SUFFIXES = [
  '.cjs',
  '.css',
  '.d.ts',
  '.html',
  '.js',
  '.json',
  '.jsx',
  '.mjs',
  '.svelte',
  '.ts',
  '.tsx',
  '.vue',
] as const;

const error = createLogger('paths', 'error');
const log = createLogger('paths');

/**
 * Спецификаторы модулей одного файла: статические `import`/`export … from`, вызовы `import()` и
 * `require`, и `vi.mock`/`doMock` — сюиты резолвят через них фикстуры так же, как импорты.
 * Сбор идёт по дереву разбора, а не по тексту: путь в комментарии или в строке-образце кода узлом не
 * является, поэтому ложных срабатываний этого класса не остаётся.
 * @param typescript Модуль `typescript`, которым выполняется разбор.
 * @param source Содержимое файла.
 * @param fileName Абсолютный путь файла — по нему подбирается формат разбора.
 * @returns Относительные спецификаторы и их смещения в тексте.
 */
function collectSpecifiers(typescript: typeof ts, source: string, fileName: string): SpecifierRef[] {
  const file = typescript.createSourceFile(fileName, source, typescript.ScriptTarget.Latest, true);
  const found: SpecifierRef[] = [];

  /** Записывает узел, если это относительный строковый спецификатор. */
  const record = (node: ts.Expression | undefined): void => {
    if (node && typescript.isStringLiteral(node) && node.text.startsWith('.')) {
      found.push({ position: node.getStart(), specifier: node.text });
    }
  };

  const visit = (node: ts.Node): void => {
    if (typescript.isImportDeclaration(node) || typescript.isExportDeclaration(node)) {
      record(node.moduleSpecifier);
    } else if (typescript.isCallExpression(node)) {
      const callee = node.expression;
      const isImportCall = callee.kind === typescript.SyntaxKind.ImportKeyword;
      const isRequireCall = typescript.isIdentifier(callee) && callee.text === 'require';
      const isMockCall = typescript.isPropertyAccessExpression(callee) && /^(?:doMock|mock)$/u.test(callee.name.text);

      if (isImportCall || isMockCall || isRequireCall) {
        record(node.arguments[0]);
      }
    }

    typescript.forEachChild(node, visit);
  };

  visit(file);

  return found;
}

/**
 * Резолвится ли путь на диске: как написан, без расширения, с любым из кодовых, либо как каталог с
 * индексом. Подмена нужна, что TypeScript-источник пишет `./plugin.js`, а файл лежит как `./plugin.ts`.
 * @param absolutePath Разрешённый абсолютный путь.
 * @returns Есть ли файл или каталог с индексом хотя бы в одной из записей.
 */
function isResolvable(absolutePath: string): boolean {
  const dir = path.dirname(absolutePath);
  const base = path.basename(absolutePath);
  const extension = path.extname(base);
  const stem = extension ? base.slice(0, -extension.length) : base;
  const spellings = [base, stem, ...RESOLVE_SUFFIXES.map((suffix) => `${stem}${suffix}`)];

  for (const spelling of spellings) {
    const file = path.join(dir, spelling);

    if (existsSync(file)) {
      return true;
    }

    // Каталог модуля: `./card` живёт как `./card/index.ts`, а `./card.html` — как `./card/index.html`.
    const index = path.join(file, extension ? `index${extension}` : 'index.ts');

    if (existsSync(index) || existsSync(path.join(file, 'index'))) {
      return true;
    }
  }

  return false;
}

/**
 * Номер строки по смещению в тексте — 1-based, как в отчётах остальных стадий гейта.
 * @param source Содержимое файла.
 * @param position Смещение узла.
 * @returns Номер строки.
 */
function lineOf(source: string, position: number): number {
  return source.slice(0, position).split('\n').length;
}

/**
 * Модуль `typescript` подгружается лениво: он опциональный peer, и в хосте без него стадия
 * пропускается, а не падает на загрузке CLI.
 * @returns Простыню разбора или `undefined`, когда модуль не найден.
 */
async function loadTypeScript(): Promise<typeof ts | undefined> {
  try {
    return await import('typescript');
  } catch {
    return undefined;
  }
}

/**
 * Проходит дерево и отвечает, все ли относительные спецификаторы модулей резолвятся. Гейт нужен после
 * переезда сюит и фикстур: тип-проверка молчит там, где файл выпал из проекта — разбор не находит модуль,
 * область видимости становится `any`, и сюиты краснеют уже без объяснения причины.
 * @param options Каталог репозитория и необязательный список файлов вместо обхода git.
 * @returns Код выхода: 0, когда путей-фантомов нет.
 */
async function lintModulePaths({ directory, files }: LintPathsOptions): Promise<number> {
  const typescript = await loadTypeScript();

  if (!typescript) {
    log('Skipped (typescript is not installed)');
    return 0;
  }

  const relativeFiles = files ?? listCodeFiles(directory);
  const broken: BrokenSpecifier[] = [];

  if (relativeFiles.length === 0) {
    log('Skipped (no tracked code files)');
    return 0;
  }

  for (const relative of relativeFiles) {
    if (!CODE_FILE.test(relative)) {
      continue;
    }

    const file = path.resolve(directory, relative);
    const base = path.dirname(file);
    const source = readFileSync(file, 'utf8');

    for (const { position, specifier } of collectSpecifiers(typescript, source, file)) {
      if (NOT_A_FILE_PATH.test(specifier)) {
        continue;
      }

      const resolved = path.resolve(base, specifier);
      const relativeTarget = path.relative(directory, resolved);

      // Путь за корнем проверяется как есть: `existsSync` отвечает честно, а монорепо импортирует и
      // соседний пакет. Внутри корня каталог сборки из списка исключений.
      if (relativeTarget && !relativeTarget.startsWith('..') && GENERATED_DIR.test(relativeTarget)) {
        continue;
      }

      if (!isResolvable(resolved)) {
        broken.push({ file: relative.split(path.sep).join('/'), line: lineOf(source, position), specifier });
      }
    }
  }

  for (const entry of broken) {
    error(`${entry.file}:${entry.line} ${entry.specifier}`);
  }

  return broken.length === 0 ? 0 : 1;
}

/**
 * Файлы репозитория с кодовыми расширениями. Основной источник — git: он же знает, что игнорируется,
 * поэтому сборочный вывод, `site/` и `tmp/` в проход не попадают. Вне репозитория (или когда git
 * недоступен) берется обход дерева с тем же списком каталов сборки.
 * @param directory Каталог, от которого считаются пути.
 * @returns Относительные пути файлов для проверки.
 */
function listCodeFiles(directory: string): string[] {
  let entries: string[];

  try {
    const listed = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '-z'], {
      cwd: directory,
      encoding: 'utf8',
      // Ответ репозитория читается из stdout; `fatal: not a git repository` на stderr — штатный путь
      // в обход дерева, печатать его в лог гейта не за чем.
      stdio: ['ignore', 'pipe', 'ignore'],
    });

    entries = listed.split('\0');
  } catch {
    entries = walkDirectory(directory, '');
  }

  return entries.filter((entry) => entry && CODE_FILE.test(entry));
}

/**
 * Обход дерева для случая, когда git не отвечает: каталоги сборки и служебные пропускаются.
 * @param root Каталог обхода.
 * @param prefix Путь уже пройденного подкаталога от корня.
 * @returns Относительные пути всех файлов.
 */
function walkDirectory(root: string, prefix: string): string[] {
  const found: string[] = [];

  for (const entry of readdirSync(path.join(root, prefix), { withFileTypes: true })) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;

    if (entry.isDirectory()) {
      if (!GENERATED_DIR.test(relative) && !entry.name.startsWith('.')) {
        found.push(...walkDirectory(root, relative));
      }

      continue;
    }

    if (entry.isFile()) {
      found.push(relative);
    }
  }

  return found;
}

export type { BrokenSpecifier, LintPathsOptions };
export { lintModulePaths };
