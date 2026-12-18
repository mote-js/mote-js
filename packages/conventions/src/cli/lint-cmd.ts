#!/usr/bin/env node

import { execSync } from 'node:child_process';
import fs from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { createLogger } from './helpers/log.js';
import { buildRunScriptCommand, detectPackageManager } from './helpers/package-manager.js';
import { readPackageJson } from './helpers/read-package-json.js';
import { lintMarkdown } from './md-lint.js';

const cwd = process.cwd();
const error = createLogger('lint', 'error');
const log = createLogger('lint');

const { values } = parseArgs({
  options: { fix: { default: false, type: 'boolean' } },
  strict: false,
});

const isFix = values.fix;

let hasErrors = false;

function resolvePkgBin(packageName: string, binName: string = packageName): string {
  let dir;

  try {
    dir = dirname(fileURLToPath(import.meta.resolve(`${packageName}/package.json`)));
  } catch {
    // Package not resolvable via import.meta.resolve — fall back to bin name on PATH.
  }

  if (!dir) {
    return binName;
  }

  const pkgJson = readPackageJson(resolve(dir, 'package.json'));
  const binField = pkgJson.bin;
  const binEntry = typeof binField === 'string' ? binField : binField?.[binName];

  if (typeof binEntry !== 'string') {
    return binName;
  }

  const binPath = resolve(dir, binEntry);
  return fs.existsSync(binPath) ? binPath : binName;
}

function run(label: string, cmd: string): void {
  log(label);
  try {
    execSync(cmd, { cwd, stdio: 'inherit' });
  } catch {
    hasErrors = true;
    error(`failed: ${cmd}`);
  }
}

async function main(): Promise<void> {
  /**
   * ESLint
   * --no-error-on-unmatched-pattern: ESLint 10 считает конфиги без `files` несоответствующими,
   * поэтому пустой репозиторий (без исходников) иначе падал бы с "all files ignored".
   */
  const eslintBin = resolvePkgBin('eslint');
  run(
    'ESLint…',
    `node "${eslintBin}" . --no-error-on-unmatched-pattern --cache --cache-location=node_modules/.cache/eslint${isFix ? ' --fix' : ''}`,
  );

  const stylelintConfig = resolve(cwd, 'stylelint.config.js');

  if (fs.existsSync(stylelintConfig)) {
    const stylelintBin = resolvePkgBin('stylelint');
    run(
      'Stylelint…',
      `node "${stylelintBin}" "**/*.css" --ignore-path .gitignore --allow-empty-input${isFix ? ' --fix' : ''}`,
    );
  }

  log('Markdown…');
  const exitCode = await lintMarkdown({ directory: cwd, extraArgs: isFix ? ['--fix'] : [] });

  if (exitCode !== 0) {
    hasErrors = true;
  }

  /**
   * Biome — форматтер последним: мутирующие линтеры выше могут оставить неотформатированный код,
   * финальный проход биома приводит всё дерево к единому виду.
   */
  const biomeBin = resolvePkgBin('@biomejs/biome', 'biome');
  run('Biome…', `node "${biomeBin}" check .${isFix ? ' --write' : ''}`);

  if (hasErrors) {
    log('Typecheck skipped (lint errors)');
  } else {
    // The host runs whichever manager its lockfile names, so `conventions lint` works on npm workspaces too.
    run('Typecheck…', buildRunScriptCommand(detectPackageManager(cwd), 'typecheck'));
  }

  if (hasErrors) {
    error('lint failed');
  } else {
    log('done');
  }

  process.exit(hasErrors ? 1 : 0);
}

await main();
