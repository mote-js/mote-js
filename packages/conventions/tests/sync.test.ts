import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { syncPnpmWorkspace, syncVersions, syncWorkflowPnpmVersion } from '../src/cli/helpers/sync.js';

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

describe('syncPnpmWorkspace', () => {
  /** Пишет `pnpm-workspace.yaml` и манифест с объявленной версией пакета. */
  const stageWorkspace = (manifest: Record<string, unknown>, workspace: string): string => {
    fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify(manifest));
    const workspacePath = path.join(root, 'pnpm-workspace.yaml');
    fs.writeFileSync(workspacePath, workspace);
    return workspacePath;
  };

  it('переставляет пин exclude на версию из манифеста', () => {
    const workspacePath = stageWorkspace(
      { dependencies: { '@mote-js/sort-core': '0.3.0' } },
      'minimumReleaseAgeExclude:\n  - "@mote-js/sort-core@0.2.0"\n',
    );
    syncPnpmWorkspace(root);
    expect(fs.readFileSync(workspacePath, 'utf-8')).toContain('- "@mote-js/sort-core@0.3.0"');
  });

  it('переносит некавыченную scoped-запись в кавышки доминирующего стиля и срезает компараторы', () => {
    const workspacePath = stageWorkspace(
      { devDependencies: { '@mote-js/sort-core': '^0.3.0' } },
      'minimumReleaseAgeExclude:\n  - "@mote-js/eslint-plugin@0.4.0"\n  - @mote-js/sort-core@0.2.0\n',
    );
    syncPnpmWorkspace(root);
    expect(fs.readFileSync(workspacePath, 'utf-8')).toBe(
      'minimumReleaseAgeExclude:\n  - "@mote-js/eslint-plugin@0.4.0"\n  - "@mote-js/sort-core@0.3.0"\n',
    );
  });

  it('оставляет некавыченный не-scoped пин без кавычек', () => {
    const workspacePath = stageWorkspace(
      { dependencies: { eslint: '10.0.0' } },
      'minimumReleaseAgeExclude:\n  - eslint@9.0.0\n',
    );
    syncPnpmWorkspace(root);
    expect(fs.readFileSync(workspacePath, 'utf-8')).toBe('minimumReleaseAgeExclude:\n  - eslint@10.0.0\n');
  });

  it('не трогает чужие блоки и пакеты, отсутствующие в манифесте', () => {
    const workspace = [
      'onlyBuiltDependencies:',
      '  - esbuild',
      'minimumReleaseAgeExclude:',
      '  - "@other/pkg@1.0.0"',
      'packages:',
      '  - "packages/*"',
    ].join('\n');
    const workspacePath = stageWorkspace({ dependencies: { '@mote-js/sort-core': '0.3.0' } }, workspace);
    syncPnpmWorkspace(root);
    expect(fs.readFileSync(workspacePath, 'utf-8')).toBe(workspace);
  });

  it('молчит без pnpm-workspace.yaml', () => {
    stage({ devDependencies: { '@biomejs/biome': '2.6.10' } });
    expect(() => {
      syncPnpmWorkspace(root);
    }).not.toThrow();
  });
});

describe('syncWorkflowPnpmVersion', () => {
  /** Пишет workflow с пином `pnpm/action-setup` и возвращает его путь. */
  const stageWorkflow = (body: string): string => {
    const dir = path.join(root, '.github', 'workflows');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'ci.yml');
    fs.writeFileSync(file, body);
    return file;
  };

  /** Тело workflow с `pnpm/action-setup`, запинённым на указанный мажор. */
  const pin = (major: string): string =>
    ['steps:', '  - uses: pnpm/action-setup@v6.1.1', '    with:', `      version: ${major}`, ''].join('\n');

  it('поднимает мажор, когда CI отстал локального', () => {
    const file = stageWorkflow(pin('11'));
    syncWorkflowPnpmVersion(root, 12);
    expect(fs.readFileSync(file, 'utf-8')).toContain('version: 12');
  });

  it('оставляет мажор, когда CI впереди локального', () => {
    const file = stageWorkflow(pin('13'));
    syncWorkflowPnpmVersion(root, 12);
    expect(fs.readFileSync(file, 'utf-8')).toContain('version: 13');
    expect(vi.mocked(console.warn)).toHaveBeenCalled();
  });

  it('не переписывает файл, когда пин уже совпадает', () => {
    const file = stageWorkflow(pin('12'));
    const before = fs.readFileSync(file, 'utf-8');
    syncWorkflowPnpmVersion(root, 12);
    expect(fs.readFileSync(file, 'utf-8')).toBe(before);
    expect(vi.mocked(console.warn)).not.toHaveBeenCalled();
  });

  it('предупреждает о pnpm/action-setup без пина версии', () => {
    const file = stageWorkflow(['steps:', '  - uses: pnpm/action-setup@v6.1.1', ''].join('\n'));
    syncWorkflowPnpmVersion(root, 12);
    expect(fs.readFileSync(file, 'utf-8')).toContain('pnpm/action-setup@v6.1.1');
    expect(vi.mocked(console.warn)).toHaveBeenCalled();
  });

  it('молчит без каталога workflow', () => {
    expect(() => {
      syncWorkflowPnpmVersion(root, 12);
    }).not.toThrow();
  });
});
