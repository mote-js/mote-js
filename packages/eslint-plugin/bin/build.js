#!/usr/bin/env node

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildPackage } from '@mote-js/tooling/bin/rolldown/build-package.mjs';

// The engine is a declared dependency, so it stays outside the bundle: embedding it would freeze whatever
// `packages/sort-core/build` happened to hold at build time, and workspace order decides which that is.
// `htmlparser2` feeds the template parser and `typescript-eslint` the stack factory — both are runtime
// imports of the host, and bundling either would inline hundreds of thousands of lines.
const EXTERNAL = [
  '@mote-js/sort-core',
  '@typescript-eslint/utils',
  'eslint',
  'htmlparser2',
  'minimatch',
  'typescript',
  'typescript-eslint',
];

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
