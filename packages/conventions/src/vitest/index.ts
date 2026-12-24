import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Готовая часть конфига vitest — `defineConfig` принимает её как есть. */
type VitestPresetConfig = {
  resolve?: { alias: Array<{ find: string; replacement: string }> };
  root: string;
  test: { environment: 'node'; include: string[]; testTimeout: number };
};

/** Настройки пресета: всё остальное хост дописывает поверх своего объекта конфига. */
type VitestPresetOptions = {
  /** Пакет → путь к его исходникам от папки конфиг-файла; нужен, когда `exports` соседнего пакета указывают на `dist/`. */
  aliases?: Record<string, string>;
  /** `import.meta.url` конфиг-файла: от него считаются `root` и относительные пути алиасов. */
  from?: string;
  /** Глобы тестов; по умолчанию — `.test.ts` в любом каталоге `tests/`. */
  include?: string[];
};

/**
 * Сюита лежит в `tests/` рядом с тестируемым модулем: глоб берёт любой такой каталог — и
 * `src/<модуль>/tests/`, и корневой `tests/`. Тесты берутся исходниками, сборка не должна быть
 * условием проверки.
 */
const DEFAULT_INCLUDE = ['**/tests/**/*.test.ts'];

/** Потолочный таймаут случая: догфудинг поднимает полный eslint-стек, и пять секунд ему малы. */
const TEST_TIMEOUT_MS = 30_000;

/**
 * Собирает общую для пакетов и хостов часть конфига vitest: корень — папка конфиг-файла, окружение —
 * `node`, тесты — `.test.ts` в любом каталоге `tests/`. Алиасы на исходники соседних пакетов остаются
 * у хоста: только он знает, чьи `exports` указывают на `dist/`.
 */
function createRecommendedVitestConfig(options: VitestPresetOptions = {}): VitestPresetConfig {
  const baseDir = options.from === undefined ? process.cwd() : path.dirname(fileURLToPath(options.from));
  const alias = Object.entries(options.aliases ?? {}).map(([find, target]) => ({
    find,
    replacement: path.resolve(baseDir, target),
  }));

  return {
    ...(alias.length > 0 ? { resolve: { alias } } : {}),
    root: baseDir,
    test: { environment: 'node', include: options.include ?? DEFAULT_INCLUDE, testTimeout: TEST_TIMEOUT_MS },
  };
}

export type { VitestPresetConfig, VitestPresetOptions };
export { createRecommendedVitestConfig };
