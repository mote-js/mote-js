#!/usr/bin/env node

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { build } from 'rolldown';

const require = createRequire(import.meta.url);

/**
 * Runs the TypeScript compiler in build mode (`tsc -b`) against a project,
 * resolving the `typescript` binary from the hoisted install — package-manager
 * agnostic (runs the compiler through `node`, not a package-manager shim).
 *
 * Build mode walks the project's `references` first, so each package emits its
 * dependency declarations before itself: per-package builds stay order-
 * independent and self-contained (usable from `prepublishOnly` or a single
 * `npm run build -w <pkg>`).
 *
 * @param options
 * @param options.cwd Package root that the project path is relative to.
 * @param options.project tsconfig path relative to `cwd`.
 */
function runTsc({ cwd, project }) {
  const tscBin = require.resolve('typescript/bin/tsc');
  execFileSync(process.execPath, [tscBin, '-b', project], { cwd, stdio: 'inherit' });
}

/**
 * @param options
 * @param options.packageRoot Absolute package root.
 * @param options.entry Rolldown input.
 * @param options.outFile Absolute output .js path.
 * @param [options.external]
 * @param [options.banner]
 * @param [options.codeSplitting]
 * @param [options.tscProject] Relative to packageRoot; runs before Rolldown when set.
 * @param [options.cleanBuildDir] Whether to wipe `build/` before tsc (default `all`).
 */
async function buildPackage({
  banner,
  cleanBuildDir = 'all',
  codeSplitting = false,
  entry,
  external = [],
  outFile,
  packageRoot,
  tscProject,
}) {
  const outDir = path.dirname(outFile);
  if (cleanBuildDir === 'all') {
    fs.rmSync(outDir, { force: true, recursive: true });
  }
  fs.mkdirSync(outDir, { recursive: true });

  if (tscProject !== undefined) {
    if (cleanBuildDir === 'all') {
      // `tsc -b` доверяет .tsbuildinfo и пропускает эмита, если посчитает проект
      // актуальным — после вытирания build/ декларации иначе молча не переиздаются.
      const buildInfo = path.join(packageRoot, `${path.basename(tscProject, '.json')}.tsbuildinfo`);
      fs.rmSync(buildInfo, { force: true });
    }
    runTsc({ cwd: packageRoot, project: tscProject });
  }

  await build({
    external,
    input: entry,
    output: {
      ...(banner === undefined ? {} : { banner }),
      ...(codeSplitting ? { dir: outDir } : { file: outFile }),
      codeSplitting,
      format: 'esm',
      minify: false,
      ...(tscProject === undefined ? {} : { sourcemap: true }),
    },
    platform: 'node',
  });

  if (banner !== undefined && process.platform !== 'win32') {
    fs.chmodSync(outFile, 0o755);
  }
}

export { buildPackage, runTsc };
