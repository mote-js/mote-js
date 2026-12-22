#!/usr/bin/env node

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runTsc } from '@mote-js/tooling/bin/rolldown/build-package.mjs';

const packageRoot = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

try {
  runTsc({ cwd: packageRoot, project: 'tsconfig.build.json' });
} catch (cause) {
  console.error(cause instanceof Error ? cause.message : String(cause));
  process.exit(1);
}
