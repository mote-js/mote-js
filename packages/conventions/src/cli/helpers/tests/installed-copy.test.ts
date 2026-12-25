import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { hasCopyChanged, readInstalledVersion, refreshGeneratedFiles } from '../installed-copy.js';

const COPY_ROOT = path.join('node_modules', '@mote-js', 'conventions');

let root = '';

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'conventions-installed-copy-'));
});

afterEach(() => {
  fs.rmSync(root, { force: true, recursive: true });
});

/**
 * Ставит копию пакета в репозиторий хоста. CLI — подделка, дописывающая имя команды в файл журнала,
 * чтобы прогон было видно без настоящего `dist`.
 * @param version Версия копии.
 * @param options `cli: false` — манифест есть, собранного входа нет.
 * @returns Путь, по которому подделка пишет вызовы.
 */
const stageCopy = (version: string, { cli = true }: { cli?: boolean } = {}): string => {
  fs.mkdirSync(path.join(root, COPY_ROOT), { recursive: true });
  fs.writeFileSync(
    path.join(root, COPY_ROOT, 'package.json'),
    JSON.stringify({ name: '@mote-js/conventions', version }),
  );

  const callsPath = path.join(root, 'calls.txt');

  if (cli) {
    fs.mkdirSync(path.join(root, COPY_ROOT, 'dist'), { recursive: true });
    fs.writeFileSync(
      path.join(root, COPY_ROOT, 'dist', 'cli.js'),
      `require('node:fs').appendFileSync(${JSON.stringify(callsPath)}, process.argv[2] + '\\n');\n`,
    );
  }

  return callsPath;
};

describe('hasCopyChanged', () => {
  it('не видит повода, когда версия копии та же', () => {
    expect(hasCopyChanged('0.5.2', '0.5.2')).toBe(false);
  });

  it('видит повод, когда установка поставила другой выпуск', () => {
    expect(hasCopyChanged('0.5.2', '0.5.3')).toBe(true);
  });

  it('считает сменой появление копии, которой не было', () => {
    expect(hasCopyChanged(undefined, '0.5.3')).toBe(true);
  });

  it('не считает сменой исчезновение копии: перегонять нечем', () => {
    expect(hasCopyChanged('0.5.3', undefined)).toBe(false);
  });
});

describe('readInstalledVersion', () => {
  it('читает версию установленной копии', () => {
    stageCopy('0.5.3');

    expect(readInstalledVersion(root)).toBe('0.5.3');
  });

  it('отвечает undefined, когда копии в репозитории нет', () => {
    expect(readInstalledVersion(root)).toBeUndefined();
  });

  it('отвечает undefined на манифест, который не разбирается', () => {
    fs.mkdirSync(path.join(root, COPY_ROOT), { recursive: true });
    fs.writeFileSync(path.join(root, COPY_ROOT, 'package.json'), '{ not json');

    expect(readInstalledVersion(root)).toBeUndefined();
  });
});

describe('refreshGeneratedFiles', () => {
  it('перегоняет производные файлы копией, которую поставила установка', () => {
    const callsPath = stageCopy('0.5.3');

    refreshGeneratedFiles(root, '0.5.2');

    expect(fs.readFileSync(callsPath, 'utf-8').trim().split('\n')).toEqual([
      'setup-agents',
      'setup-hooks',
      'setup-nvmrc',
      'setup-vscode',
    ]);
  });

  it('не трогает производные файлы, пока версия копии не двинулась', () => {
    const callsPath = stageCopy('0.5.2');

    refreshGeneratedFiles(root, '0.5.2');

    expect(fs.existsSync(callsPath)).toBe(false);
  });

  it('обходится без перегона, пока копия не собрана: у workspace-ссылки dist появляется после сборки', () => {
    const callsPath = stageCopy('0.5.3', { cli: false });

    refreshGeneratedFiles(root, '0.5.2');

    expect(fs.existsSync(callsPath)).toBe(false);
  });
});
