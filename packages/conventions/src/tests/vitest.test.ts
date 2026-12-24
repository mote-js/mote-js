import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';

import { createRecommendedVitestConfig } from '../vitest/index.js';

/** Путь конфиг-файла во временной вложенной папке: пресет считает от него `root` и алиасы. */
function stageConfigUrl(): string {
  return pathToFileURL(path.resolve(process.cwd(), 'pkg', 'nested', 'vitest.config.ts')).href;
}

describe('createRecommendedVitestConfig — дефолты конвенции', () => {
  it('берёт корень из папки конфиг-файла и задаёт окружение с глобом тестов', () => {
    const config = createRecommendedVitestConfig({ from: stageConfigUrl() });
    expect(config.root).toBe(path.resolve(process.cwd(), 'pkg', 'nested'));
    expect(config.test).toEqual({ environment: 'node', include: ['**/tests/**/*.test.ts'], testTimeout: 30_000 });
  });

  it('не привносит `resolve`, когда алиасов нет', () => {
    expect(createRecommendedVitestConfig({ from: stageConfigUrl() }).resolve).toBeUndefined();
  });

  it('хост дополняет глобы, не теряя остальное', () => {
    const config = createRecommendedVitestConfig({
      from: stageConfigUrl(),
      include: ['**/tests/**/*.test.js', '**/tests/**/*.test.ts'],
    });
    expect(config.test.include).toEqual(['**/tests/**/*.test.js', '**/tests/**/*.test.ts']);
    expect(config.test.environment).toBe('node');
  });
});

describe('createRecommendedVitestConfig — алиасы на исходники', () => {
  it('резолвит относительный путь алиаса от папки конфиг-файла', () => {
    const config = createRecommendedVitestConfig({
      aliases: { '@mote-js/sort-core': '../sort-core/src/index.ts' },
      from: stageConfigUrl(),
    });
    expect(config.resolve?.alias).toEqual([
      {
        find: '@mote-js/sort-core',
        replacement: path.resolve(process.cwd(), 'pkg', 'sort-core', 'src', 'index.ts'),
      },
    ]);
  });
});
