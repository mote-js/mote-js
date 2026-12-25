#!/usr/bin/env node

import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

// Сгенерированное состояние репозитория: `AGENTS.md`, хук pre-commit, пин Node и проекции `.vscode/`.
// Скрипт живёт в `prepare`, который pnpm запускает и на чистом checkout — там CLI `@mote-js/conventions`
// ещё не собран, поэтому пропуск до первой сборки норма, а не ошибка. `pnpm agents` требует обратного
// через `--strict`. Порядок в цепочке роли не играет: заглушку `.husky/_` создаёт `husky` в конце, а тело
// хука от неё не зависит.
const SUBCOMMANDS = ['setup-agents', 'setup-hooks', 'setup-nvmrc', 'setup-vscode'];

const rootDir = path.resolve(import.meta.dirname, '../..');
const cliPath = path.join(rootDir, 'packages', 'conventions', 'dist', 'cli.js');

/**
 * Прогоняет подкоманду собранного CLI и гасит процесс на первом же неуспешном статусе.
 *
 * @param subcommand имя подкоманды `conventions`.
 * @returns
 */
function runSubcommand(subcommand: string): void {
  const result = spawnSync(process.execPath, [cliPath, subcommand], { cwd: rootDir, stdio: 'inherit' });
  const status = result.status ?? 1;

  if (status !== 0) {
    process.exit(status);
  }
}

if (!existsSync(cliPath)) {
  console.info(`Generated state was not refreshed: ${cliPath} is missing — run \`pnpm build\` first.`);
  process.exit(0);
}

for (const subcommand of SUBCOMMANDS) {
  runSubcommand(subcommand);
}
