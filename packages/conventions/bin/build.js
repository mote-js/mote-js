#!/usr/bin/env node

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildPackage, runTsc } from '@mote-js/tooling/bin/rolldown/build-package.mjs';

const CLI_EXTERNAL = [
  'markdownlint-cli2',
  /^markdownlint/,
  /^micromark/,
  /^mdast/,
  /^unist-util/,
  /^node:/,
  '@mote-js/eslint-plugin',
  '@mote-js/stylelint-plugin',
];

const packageRoot = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

try {
  runTsc({ cwd: packageRoot, project: 'tsconfig.build.json' });

  await buildPackage({
    banner: '#!/usr/bin/env node',
    cleanBuildDir: 'none',
    codeSplitting: false,
    entry: path.join(packageRoot, 'src', 'cli', 'entry.ts'),
    external: CLI_EXTERNAL,
    outFile: path.join(packageRoot, 'build', 'cli.js'),
    packageRoot,
  });
} catch (cause) {
  console.error(cause instanceof Error ? cause.message : String(cause));
  process.exit(1);
}
