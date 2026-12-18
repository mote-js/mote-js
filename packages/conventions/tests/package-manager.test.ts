import fs from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  buildInstallCommand,
  buildRunScriptCommand,
  buildUpdateCommands,
  detectPackageManager,
} from '../src/cli/helpers/package-manager.js';

const GROUPS = { dependencies: ['zod'], devDependencies: ['eslint'] };

/** Держит в памяти только те локфайлы, которые перечислены. */
const stubLockfiles = (...names: string[]): void => {
  vi.spyOn(fs, 'existsSync').mockImplementation((target) => names.some((name) => String(target).endsWith(name)));
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe('buildInstallCommand', () => {
  it('пишет install одинаково на любом из менеджеров', () => {
    expect(buildInstallCommand('bun')).toBe('bun install');
    expect(buildInstallCommand('npm')).toBe('npm install');
    expect(buildInstallCommand('pnpm')).toBe('pnpm install');
    expect(buildInstallCommand('yarn')).toBe('yarn install');
  });
});

describe('buildRunScriptCommand', () => {
  it('требует слово run только у npm', () => {
    expect(buildRunScriptCommand('npm', 'lint')).toBe('npm run lint');
    expect(buildRunScriptCommand('bun', 'lint')).toBe('bun lint');
    expect(buildRunScriptCommand('pnpm', 'lint')).toBe('pnpm lint');
    expect(buildRunScriptCommand('yarn', 'lint')).toBe('yarn lint');
  });
});

describe('buildUpdateCommands', () => {
  it('молчит, когда поднимать нечего', () => {
    expect(buildUpdateCommands('npm', { dependencies: [], devDependencies: [] })).toEqual([]);
    expect(buildUpdateCommands('pnpm', { dependencies: [], devDependencies: [] })).toEqual([]);
  });

  it('разносит секции манифеста npm на две команды, сохраняя состав', () => {
    expect(buildUpdateCommands('npm', GROUPS)).toEqual([
      'npm install --save-prod zod@latest',
      'npm install --save-dev eslint@latest',
    ]);
  });

  it('выпускает одну команду там, где секцию выбирает менеджер', () => {
    expect(buildUpdateCommands('bun', GROUPS)).toEqual(['bun update --latest zod eslint']);
    expect(buildUpdateCommands('pnpm', GROUPS)).toEqual(['pnpm update --latest zod eslint']);
    expect(buildUpdateCommands('yarn', GROUPS)).toEqual(['yarn upgrade zod@latest eslint@latest']);
  });

  it('не зовёт npm за пустую секцию, если вторая заполнена', () => {
    expect(buildUpdateCommands('npm', { dependencies: [], devDependencies: ['eslint'] })).toEqual([
      'npm install --save-dev eslint@latest',
    ]);
  });
});

describe('detectPackageManager', () => {
  it('называет менеджера по его локфайлу', () => {
    stubLockfiles('pnpm-lock.yaml');
    expect(detectPackageManager('/repo')).toBe('pnpm');
  });

  it('отдаёт bun, когда его локфайл лежит рядом с npm-ным', () => {
    stubLockfiles('bun.lock', 'package-lock.json');
    expect(detectPackageManager('/repo')).toBe('bun');
  });

  it('считает npm, когда локфайлов нет вовсе', () => {
    stubLockfiles();
    expect(detectPackageManager('/repo')).toBe('npm');
  });

  it('не путает yarn.lock с чужим lock-файлом', () => {
    stubLockfiles('yarn.lock');
    expect(detectPackageManager('/repo')).toBe('yarn');
  });
});
