#!/usr/bin/env node

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { build } from 'rolldown';

const require = createRequire(import.meta.url);

/**
 * Options of the shared package build: declarations via `tsc -b`, bundle via rolldown.
 *
 * @typedef {object} BuildPackageOptions
 * @property {string} [banner] Header comment prepended to the bundle.
 * @property {'all'|'none'} [cleanBuildDir] Whether to wipe the output directory before building (`all`).
 * @property {boolean} [codeSplitting] Split into chunks instead of one file (`false`).
 * @property {string[]} [external] Module names kept out of the bundle — every transitive import of an entry must appear here or the bundle balloons (`[]`).
 * @property {string | string[] | Record<string, string>} entry Rolldown input — one entry, several sharing chunks under `codeSplitting`, or a name→path map whose keys name the output files.
 * @property {string} outFile Absolute output .js path.
 * @property {string} packageRoot Absolute package root.
 * @property {string} [tscProject] tsconfig path relative to `packageRoot`; runs before Rolldown when set.
 */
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
 * @param {object} options
 * @param {string} options.cwd Package root that the project path is relative to.
 * @param {string} options.project tsconfig path relative to `cwd`.
 * @returns {void}
 */
function runTsc({ cwd, project }) {
  const tscBin = require.resolve('typescript/bin/tsc');
  execFileSync(process.execPath, [tscBin, '-b', project], { cwd, stdio: 'inherit' });
}

/**
 * Builds one package entry: wipes the output directory when asked, runs the
 * TypeScript project when set, then bundles with rolldown.
 *
 * @param {BuildPackageOptions} options
 * @returns {Promise<void>}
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
