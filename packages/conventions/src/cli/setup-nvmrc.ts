#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';

import { readEnginesMajor } from './helpers/node-pin.js';
import { findPackageRoot } from './helpers/package-root.js';
import { readPackageJson } from './helpers/read-package-json.js';

/** Name of the shared pin under the package's `config/`, and the file the host keeps at its root. */
const SHARED_PIN = 'nvmrc';

const TARGET = '.nvmrc';

const cwd = process.cwd();

/**
 * Reports a manifest whose `engines.node` asks for another major than the pin it just received: the two files
 * answer the same question for different readers — the version manager and the package manager — and a bump
 * that reaches only one of them shows up as a green CI running on a Node the package claims not to support.
 * @param pinMajor Major the shared pin names.
 */
function warnOnEngineDrift(pinMajor: null | number): void {
  const manifest = path.join(cwd, 'package.json');

  if (pinMajor === null || !fs.existsSync(manifest)) {
    return;
  }

  const enginesMajor = readEnginesMajor(readPackageJson(manifest).engines);

  if (enginesMajor !== null && enginesMajor !== pinMajor) {
    console.warn(
      `package.json engines.node asks for ${enginesMajor}, the shared pin is ${pinMajor} — raise one of them deliberately.`,
    );
  }
}

/**
 * Copies the shared pin over the host's `.nvmrc`. The file stays tracked: CI reads it before an install could
 * have run the generator.
 */
function setupNvmrc(): void {
  const sharedPath = path.join(findPackageRoot(import.meta.url), 'config', SHARED_PIN);

  if (!fs.existsSync(sharedPath)) {
    console.error(`${SHARED_PIN} is missing from the package — nothing was written.`);
    process.exit(1);
  }

  // The pin ships LF and is written back LF: a stray carriage return reaches `setup-node` and version managers
  // as part of the version string, which is the kind of failure a repository on `eol=lf` should not inherit.
  const pin = fs.readFileSync(sharedPath, 'utf-8').replaceAll('\r\n', '\n');
  const target = path.join(cwd, TARGET);
  const current = fs.existsSync(target) ? fs.readFileSync(target, 'utf-8') : null;

  if (current === pin) {
    console.info(`skip ${TARGET} (already current)`);
  } else {
    fs.writeFileSync(target, pin);
    console.info(`wrote ${TARGET}`);
  }

  warnOnEngineDrift(Number.parseInt(pin.trim(), 10));
}

setupNvmrc();
