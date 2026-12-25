import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

import { setupHooks } from '../setup-hooks.js';

/** Манифест хоста по умолчанию: `husky` в devDependency — сигнал, что хук здесь нужен; без него пропуск. */
const HOST_MANIFEST = '{"devDependencies":{"husky":"9.1.7"},"name":"host"}\n';

/** Форма хука из прежних выпусков — та, что уходила с кодом 0, не запустив линтеры. */
const OUTDATED_HOOK = 'npx nano-staged\n';

/** Тело хука, которое раздаёт команда: голое имя бинаря, которого husky ищет в `node_modules/.bin`. */
const SCAFFOLDED_HOOK = 'nano-staged\n';

/** Хостовые деревья, в которые писали кейсы; удаляются, когда прогон закончен. */
const roots: string[] = [];

/**
 * Строит каталог хоста с переданными файлами; манифест с объявленным husky добавляется, если кейс его не
 * переопределил, — остальные файлы пишутся как есть.
 * @param files Содержимое по путям внутри хоста.
 * @returns Абсолютный путь каталога хоста.
 */
function makeHost(files: Record<string, string> = {}): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'conventions-hooks-'));

  for (const [relative, source] of Object.entries({ 'package.json': HOST_MANIFEST, ...files })) {
    const file = path.join(root, relative);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, source, 'utf8');
  }

  roots.push(root);
  return root;
}

/**
 * Читает файл хоста.
 * @param root Каталог хоста.
 * @param relative Путь внутри него.
 */
function readHostFile(root: string, relative: string): string {
  return fs.readFileSync(path.join(root, relative), 'utf8');
}

describe('setupHooks', () => {
  it('пишет голое имя бинаря: обёртка пакета способна выйти зелёной, не запустив линтеры', () => {
    const root = makeHost();

    expect(setupHooks({ directory: root })).toBe(0);

    expect(readHostFile(root, '.husky/pre-commit')).toBe(SCAFFOLDED_HOOK);
    expect(readHostFile(root, '.husky/pre-commit')).not.toMatch(/\b(npx|pnpm exec|yarn dlx|npm exec)\b/);
  });

  it('конфиг хоста приходит из экспорта `./nanostaged`, а не копией пресета', () => {
    const root = makeHost();

    setupHooks({ directory: root });

    expect(readHostFile(root, 'nano-staged.js')).toContain("from '@mote-js/conventions/nanostaged'");
  });

  it('сводит хук прежнего выпуска, и в checkout на CRLF тоже', () => {
    const lf = makeHost({ '.husky/pre-commit': OUTDATED_HOOK });
    const crlf = makeHost({ '.husky/pre-commit': OUTDATED_HOOK.replaceAll('\n', '\r\n') });

    setupHooks({ directory: lf });
    setupHooks({ directory: crlf });

    expect(readHostFile(lf, '.husky/pre-commit')).toBe(SCAFFOLDED_HOOK);
    expect(readHostFile(crlf, '.husky/pre-commit')).toBe(SCAFFOLDED_HOOK);
  });

  it('сохраняет комментарий хоста над сгенерированной строкой — правка метаданных не делает хук хостовым', () => {
    const comment = '# Только staged-файлы; Biome — формат, ESLint — семантика.\n';
    const root = makeHost({ '.husky/pre-commit': `${comment}${OUTDATED_HOOK}` });

    setupHooks({ directory: root });

    expect(readHostFile(root, '.husky/pre-commit')).toBe(`${comment}${SCAFFOLDED_HOOK}`);
  });

  it('не трогает хук, где рядом с вызовом стоит чужая задача', () => {
    const host = 'npx nano-staged\npnpm run typecheck\n';
    const root = makeHost({ '.husky/pre-commit': host });

    setupHooks({ directory: root });

    expect(readHostFile(root, '.husky/pre-commit')).toBe(host);
  });

  it('не трогает хук, который репозиторий написал сам', () => {
    const host = 'pnpm exec nano-staged && pnpm run typecheck\n';
    const root = makeHost({ '.husky/pre-commit': host });

    setupHooks({ directory: root });

    expect(readHostFile(root, '.husky/pre-commit')).toBe(host);
  });

  it('повторный запуск ничего не меняет, поэтому `prepare` хоста безопасен', () => {
    const root = makeHost();
    setupHooks({ directory: root });

    const hook = readHostFile(root, '.husky/pre-commit');
    const config = readHostFile(root, 'nano-staged.js');

    expect(setupHooks({ directory: root })).toBe(0);

    expect(readHostFile(root, '.husky/pre-commit')).toBe(hook);
    expect(readHostFile(root, 'nano-staged.js')).toBe(config);
  });

  it('расширенный хостом конфиг остаётся как есть', () => {
    const config = "export default { '*.md': ['conventions md-lint'] };\n";
    const root = makeHost({ 'nano-staged.js': config });

    setupHooks({ directory: root });

    expect(readHostFile(root, 'nano-staged.js')).toBe(config);
  });

  it('не заводит хуков там, где husky не объявлен: `prepare` вызывает команду на каждом install', () => {
    const root = makeHost({ 'package.json': '{"name":"host"}\n' });

    expect(setupHooks({ directory: root })).toBe(0);

    expect(fs.existsSync(path.join(root, '.husky'))).toBe(false);
    expect(fs.existsSync(path.join(root, 'nano-staged.js'))).toBe(false);
  });

  it('сводит хук по одному только каталогу `.husky`, когда манифест husky не называет', () => {
    const root = makeHost({
      '.husky/pre-commit': OUTDATED_HOOK,
      'package.json': '{"name":"host"}\n',
    });

    setupHooks({ directory: root });

    expect(readHostFile(root, '.husky/pre-commit')).toBe(SCAFFOLDED_HOOK);
  });
});

afterAll(() => {
  for (const root of roots) {
    fs.rmSync(root, { force: true, recursive: true });
  }
});
