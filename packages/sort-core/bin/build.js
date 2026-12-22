#!/usr/bin/env node

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildPackage } from '@mote-js/tooling/bin/rolldown/build-package.mjs';

const EXTERNAL = ['@typescript-eslint/utils', 'eslint', 'typescript'];

const packageRoot = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

try {
  await buildPackage({
    entry: path.join(packageRoot, 'src', 'index.ts'),
    external: EXTERNAL,
    outFile: path.join(packageRoot, 'build', 'index.js'),
    packageRoot,
    tscProject: 'tsconfig.build.json',
  });
} catch (cause) {
  console.error(cause instanceof Error ? cause.message : String(cause));
  process.exit(1);
}
