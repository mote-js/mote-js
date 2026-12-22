import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { readWorkspaceNames } from '../src/cli/helpers/workspace-names.js';

let root = '';

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'conventions-workspace-names-'));
});

afterEach(() => {
  fs.rmSync(root, { force: true, recursive: true });
});

/** Создаёт каталог участника с манифестом и возвращает его путь. */
const stageMember = (dir: string, name: string): string => {
  const memberDir = path.join(root, dir);
  fs.mkdirSync(memberDir, { recursive: true });
  fs.writeFileSync(path.join(memberDir, 'package.json'), JSON.stringify({ name }));
  return memberDir;
};

describe('readWorkspaceNames', () => {
  it('читает имена из паттернов pnpm-workspace.yaml', () => {
    fs.writeFileSync(
      path.join(root, 'pnpm-workspace.yaml'),
      'packages:\n  - packages/*\n  - examples/*\n  - tooling\n',
    );
    stageMember('packages/conventions', '@mote-js/conventions');
    stageMember('examples/cookbook', 'example-cookbook');
    stageMember('tooling', '@mote-js/tooling');
    expect([...readWorkspaceNames(root)].sort()).toEqual([
      '@mote-js/conventions',
      '@mote-js/tooling',
      'example-cookbook',
    ]);
  });

  it('откатывается к полю workspaces манифеста, когда файла воркспейса нет', () => {
    fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ workspaces: ['packages/*'] }));
    stageMember('packages/core', '@mote-js/core');
    expect(readWorkspaceNames(root)).toEqual(new Set(['@mote-js/core']));
  });

  it('пропускает каталоги без манифеста и паттерны, указывающие в пустоту', () => {
    fs.writeFileSync(path.join(root, 'pnpm-workspace.yaml'), 'packages:\n  - packages/*\n  - missing/*\n');
    fs.mkdirSync(path.join(root, 'packages', 'ghost'), { recursive: true });
    stageMember('packages/core', '@mote-js/core');
    expect(readWorkspaceNames(root)).toEqual(new Set(['@mote-js/core']));
  });

  it('возвращает пустое множество, когда репозиторий не объявляет воркспейс', () => {
    expect(readWorkspaceNames(root)).toEqual(new Set());
  });
});
