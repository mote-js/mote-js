import { beforeEach, describe, expect, it, vi } from 'vitest';

import { isMoteError } from '../../src/err-code/index.js';
import { isModuleRequest, mergeConfig, resolveEntryUrl, toPosixPath } from '../../src/vite/runtime.js';

import type { Plugin } from 'vite';

/**
 * Общее у dev-сервера и сборки (8): что такое `root`, `entry` и чужой конфиг поверх нашего.
 *
 * `vite` — опциональный peer (1.10), достижим только динамическим импортом, и сюда смотрят оба места, которые
 * обязаны сказать одно и то же, когда сборщика нет. `vi.doMock` вместо `vi.mock`: кэш модуля у `loadVite` свой,
 * и следующий тест обязан увидеть настоящий сборщик.
 */
describe('общие настройки проекта (8)', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.doUnmock('vite');
  });

  it('entry — всегда url с ведущим слэшем, false означает «его нет»', () => {
    expect(resolveEntryUrl({})).toBe('/src/index.ts');
    expect(resolveEntryUrl({ entry: 'src/main.ts' })).toBe('/src/main.ts');
    expect(resolveEntryUrl({ entry: 'src\\main.ts' })).toBe('/src/main.ts');
    expect(resolveEntryUrl({ entry: false })).toBeUndefined();
  });

  it('путь для редактора — в слашах, какие бы ни были на диске', () => {
    expect(toPosixPath('dist\\client\\assets\\index.css')).toBe('dist/client/assets/index.css');
  });

  it('чужой конфиг дописывает плагины и побеждает в любом другом ключе', () => {
    const ours = { name: 'ours' } satisfies Plugin;
    const theirs = { name: 'theirs' } satisfies Plugin;
    const merged = mergeConfig(
      { build: { minify: true }, plugins: [ours], server: { port: 5173, proxy: { '/api': 'x' } } },
      { build: { outDir: 'web' }, logLevel: 'silent', plugins: [theirs], server: { port: 3000 } },
    );
    expect(merged.plugins).toEqual([ours, theirs]);
    // `proxy` переживает чужой `port`: блок склеивается, а не заменяется целиком (8).
    expect(merged.server).toEqual({ port: 3000, proxy: { '/api': 'x' } });
    expect(merged.build).toEqual({ minify: true, outDir: 'web' });
    expect(merged.logLevel).toBe('silent');
  });

  it('запрос модуля отличается от запроса страницы', () => {
    for (const url of [
      '/src/index.ts',
      '/@fs/x/y.js',
      '/node_modules/vite/client.mjs',
      '/assets/app-abc.css?direct',
      '/__mote/reload',
    ]) {
      expect(isModuleRequest(url)).toBe(true);
    }
    for (const url of ['/', '/blog/one', '/blog/один', '/нет-такой-страницы']) {
      expect(isModuleRequest(url)).toBe(false);
    }
    // Маршрут с точкой в имени — та цена, которую платят за «расширение = ассет» (8).
    expect(isModuleRequest('/feed.xml')).toBe(true);
  });

  it('vite на месте: loadVite отдаёт сборщик', async () => {
    const { loadVite } = await import('../../src/vite/runtime.js');
    const vite = await loadVite();
    expect(typeof vite.createServer).toBe('function');
  });

  it('vite не установлен: то же место говорит E_VITE_NOT_INSTALLED, а не ERR_MODULE_NOT_FOUND (1.10)', async () => {
    vi.doMock('vite', () => {
      throw new Error("Cannot find package 'vite'");
    });
    const { loadVite } = await import('../../src/vite/runtime.js');
    const err = await loadVite().catch((e: unknown) => e);
    expect(isMoteError(err)).toBe(true);
    expect((err as { code: string }).code).toBe('E_VITE_NOT_INSTALLED');
    // Текст говорит про mock-фабрику, а не про отсутствующий пакет: важно, что он дошёл до `detail`, а не
    // потерялся за нашим кодом — именно его читают в логе сборки.
    const detail = (err as { details?: { detail?: unknown } }).details?.detail;
    expect(typeof detail).toBe('string');
    expect((detail as string).length).toBeGreaterThan(0);
  });
});
