import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { checkPeerRanges, syncPeerDependencies } from '../src/cli/helpers/peer-sync.js';

/** Читает секцию `peerDependencies` манифеста с диска. */
const readPeers = (pkgPath: string): Record<string, string> => {
  const manifest = JSON.parse(fs.readFileSync(pkgPath, 'utf-8')) as { peerDependencies?: Record<string, string> };
  return manifest.peerDependencies ?? {};
};

/** Пишет манифест и возвращает путь к нему. */
const stage = (manifest: Record<string, unknown>): string => {
  const pkgPath = path.join(root, 'package.json');
  fs.writeFileSync(pkgPath, `${JSON.stringify(manifest, null, '\t')}\n`);
  return pkgPath;
};

/** Строки, которые хелпер напечатал как предупреждения. */
const warned = (): string[] => vi.mocked(console.warn).mock.calls.map((call) => String(call[0]));

let root = '';

beforeEach(() => {
  // Хелперы пишут в консоль через `createLogger` — заглушаем, чтобы vitest не печатал префикс под кейсом.
  vi.spyOn(console, 'info').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'conventions-peer-sync-'));
});

afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(root, { force: true, recursive: true });
});

describe('syncPeerDependencies', () => {
  it('зеркалит точный пин peer из devDependencies', () => {
    const pkgPath = stage({
      devDependencies: { 'typescript-eslint': '8.76.0' },
      peerDependencies: { 'typescript-eslint': '8.0.0' },
    });
    syncPeerDependencies(root);
    expect(readPeers(pkgPath)['typescript-eslint']).toBe('8.76.0');
  });

  it('оставляет диапазон peer нетронутым', () => {
    const pkgPath = stage({
      devDependencies: { 'typescript-eslint': '8.76.0' },
      peerDependencies: { 'typescript-eslint': '>=8.0.0 <9' },
    });
    syncPeerDependencies(root);
    expect(readPeers(pkgPath)['typescript-eslint']).toBe('>=8.0.0 <9');
    expect(vi.mocked(console.info)).not.toHaveBeenCalled();
  });

  it('не трогает eslint: dev-пин и peer-пол отвечают на разные вопросы', () => {
    const pkgPath = stage({
      devDependencies: { eslint: '10.17.0' },
      peerDependencies: { eslint: '>=10.14.0 <11.0.0' },
    });
    syncPeerDependencies(root);
    expect(readPeers(pkgPath).eslint).toBe('>=10.14.0 <11.0.0');
  });

  it('не переписывает манифест, когда менять нечего', () => {
    const pkgPath = stage({ devDependencies: { a: '1.0.0' }, peerDependencies: { a: '1.0.0' } });
    const before = fs.readFileSync(pkgPath, 'utf-8');
    syncPeerDependencies(root);
    expect(fs.readFileSync(pkgPath, 'utf-8')).toBe(before);
    expect(vi.mocked(console.info)).not.toHaveBeenCalled();
  });

  it('пропускает peer, которого нет в devDependencies', () => {
    const pkgPath = stage({ devDependencies: { eslint: '10.17.0' }, peerDependencies: { a: '1.0.0' } });
    syncPeerDependencies(root);
    expect(readPeers(pkgPath).a).toBe('1.0.0');
  });

  it('молчит без манифеста и без секции peer', () => {
    expect(() => {
      syncPeerDependencies(root);
    }).not.toThrow();
    stage({ devDependencies: { a: '1.0.0' } });
    expect(() => {
      syncPeerDependencies(root);
    }).not.toThrow();
    expect(vi.mocked(console.info)).not.toHaveBeenCalled();
  });
});

describe('checkPeerRanges', () => {
  it('предупреждает, когда версия вышла за пределы peer-диапазона', () => {
    stage({
      devDependencies: { 'typescript-eslint': '9.1.0' },
      peerDependencies: { 'typescript-eslint': '>=8.0.0 <9' },
    });
    checkPeerRanges(root);
    expect(warned().some((line) => line.includes('9.1.0 is outside the peer range'))).toBe(true);
  });

  it('молчит, когда версия проходит диапазон', () => {
    stage({
      devDependencies: { 'typescript-eslint': '8.76.0' },
      peerDependencies: { 'typescript-eslint': '>=8.0.0 <9' },
    });
    checkPeerRanges(root);
    expect(warned()).toHaveLength(0);
  });

  it('пропускает peer, которого нет ни в одной секции зависимостей', () => {
    stage({ devDependencies: { eslint: '10.17.0' }, peerDependencies: { 'eslint-plugin-svelte': '>=3.0.0 <4' } });
    checkPeerRanges(root);
    expect(warned()).toHaveLength(0);
  });

  it('разбирает `*`, `^`, `~` и составной диапазон', () => {
    stage({
      dependencies: { a: '7.0.0' },
      devDependencies: { c: '1.9.0', d: '1.4.5' },
      peerDependencies: { a: '<7', b: '*', c: '^1.2.3', d: '~1.4.0' },
    });
    checkPeerRanges(root);
    const lines = warned();
    expect(lines.filter((line) => line.startsWith('[conventions:renew]'))).toHaveLength(1);
    expect(lines.some((line) => line.includes('a:'))).toBe(true);
    expect(lines.some((line) => line.includes('c:'))).toBe(false);
    expect(lines.some((line) => line.includes('d:'))).toBe(false);
  });

  it('кладёт клауз нераспознанной формы в пройденные', () => {
    stage({ dependencies: { a: '1.0.0' }, peerDependencies: { a: 'x >= 1.0.0' } });
    checkPeerRanges(root);
    expect(warned()).toHaveLength(0);
  });

  it('молчит без манифеста', () => {
    expect(() => {
      checkPeerRanges(root);
    }).not.toThrow();
    expect(warned()).toHaveLength(0);
  });
});
