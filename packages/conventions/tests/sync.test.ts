import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { syncVersions } from '../src/cli/helpers/sync.js';

let root = '';

beforeEach(() => {
  // `syncVersions` пишет в консоль через `createLogger` — заглушаем, чтобы vitest не печатал
  // `[conventions:sync]` под каждым кейсом; `vi.restoreAllMocks` в afterEach возвращает оригиналы.
  vi.spyOn(console, 'info').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'conventions-sync-'));
});

afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(root, { force: true, recursive: true });
});

/** Пишет манифест с объявленным biome и (опционально) biome.json с указанной схемой. */
const stage = (manifest: Record<string, unknown>, biomeJson?: string): void => {
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify(manifest));
  if (biomeJson !== undefined) {
    fs.writeFileSync(path.join(root, 'biome.json'), biomeJson);
  }
};

describe('syncVersions', () => {
  it('переставляет версию в $schema на объявленную в devDependencies', () => {
    stage(
      { devDependencies: { '@biomejs/biome': '2.6.10' } },
      '{"$schema": "https://biomejs.dev/schemas/1.0.0/schema.json"}',
    );
    syncVersions(root);
    const text = fs.readFileSync(path.join(root, 'biome.json'), 'utf-8');
    expect(text).toContain('https://biomejs.dev/schemas/2.6.10/schema.json');
  });

  it('берёт версию из dependencies, если её нет в devDependencies', () => {
    stage(
      { dependencies: { '@biomejs/biome': '3.1.0' } },
      '{"$schema": "https://biomejs.dev/schemas/0.0.1/schema.json"}',
    );
    syncVersions(root);
    expect(fs.readFileSync(path.join(root, 'biome.json'), 'utf-8')).toContain('/schemas/3.1.0/');
  });

  it('срезает компараторы диапазона: peerDependencies пишет голую версию', () => {
    stage(
      { peerDependencies: { '@biomejs/biome': '>=2.0.0 <3' } },
      '{"$schema": "https://biomejs.dev/schemas/1.0.0/schema.json"}',
    );
    syncVersions(root);
    expect(fs.readFileSync(path.join(root, 'biome.json'), 'utf-8')).toContain('/schemas/2.0.0/');
  });

  it('не трогает файл, когда в нём нет URL схемы', () => {
    stage({ devDependencies: { '@biomejs/biome': '2.6.10' } }, '{ "formatter": {} }');
    syncVersions(root);
    expect(fs.readFileSync(path.join(root, 'biome.json'), 'utf-8')).toBe('{ "formatter": {} }');
  });

  it('молча выходит, когда biome не объявлен ни в одной секции', () => {
    stage({ devDependencies: { eslint: '10.0.0' } }, '{"$schema": "https://biomejs.dev/schemas/1.0.0/schema.json"}');
    syncVersions(root);
    expect(fs.readFileSync(path.join(root, 'biome.json'), 'utf-8')).toContain('/schemas/1.0.0/');
    expect(vi.mocked(console.warn)).not.toHaveBeenCalled();
    expect(vi.mocked(console.info)).not.toHaveBeenCalled();
  });

  it('не падает без package.json и без biome.json', () => {
    expect(() => {
      syncVersions(root);
    }).not.toThrow();
    stage({ devDependencies: { '@biomejs/biome': '2.6.10' } });
    expect(() => {
      syncVersions(root);
    }).not.toThrow();
  });
});
