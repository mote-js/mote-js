#!/usr/bin/env node

import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CLI_EXTERNAL = [
  'markdownlint-cli2',
  /^markdownlint/,
  /^micromark/,
  /^mdast/,
  /^unist-util/,
  /^node:/,
  '@mote-js/eslint-plugin',
  '@mote-js/stylelint-plugin',
  // Разбор источников для стадии paths: модуль тяжёлый, и в хосте он есть — там же, где живёт `tsc`.
  'typescript',
];

const packageRoot = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

try {
  // Bootstrap: the shared builder is part of this package's own output, so the declaration pass runs through
  // `tsc` directly here. Every other package of the family imports `@mote-js/conventions/rolldown` instead of
  // carrying a copy.
  execFileSync(
    process.execPath,
    [createRequire(import.meta.url).resolve('typescript/bin/tsc'), '-b', 'tsconfig.build.json'],
    { cwd: packageRoot, stdio: 'inherit' },
  );

  const { buildPackage } = await import('../dist/rolldown/index.js');

  await buildPackage({
    banner: '#!/usr/bin/env node',
    cleanOutDir: 'none',
    codeSplitting: false,
    entry: path.join(packageRoot, 'src', 'cli', 'entry.ts'),
    external: CLI_EXTERNAL,
    outFile: path.join(packageRoot, 'dist', 'cli.js'),
    packageRoot,
  });
} catch (cause) {
  console.error(cause instanceof Error ? cause.message : String(cause));
  process.exit(1);
}
