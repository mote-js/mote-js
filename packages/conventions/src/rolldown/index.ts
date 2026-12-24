import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { build } from 'rolldown';

/**
 * Options of the shared package build: declarations via `tsc -b`, bundle via rolldown.
 */
type BuildPackageOptions = {
  /** Header comment prepended to the bundle; a shebang here also marks the file executable. */
  banner?: string;
  /** Whether to wipe the output directory before building. */
  cleanOutDir?: 'all' | 'none';
  /** Keep shared modules in one chunk across several entries instead of emitting a single file. */
  codeSplitting?: boolean;
  /** Ambient declaration files under `src` to mirror into the output directory — `tsc` never emits them. */
  copyTypes?: string[];
  /** Rolldown input: one entry, a list of entries sharing chunks, or a name→path map whose keys name the output files. */
  entry: Record<string, string> | string | string[];
  /** Modules kept out of the bundle — every transitive import of an entry must appear here or the bundle balloons. */
  external?: (RegExp | string)[];
  /** Absolute output `.js` path. */
  outFile: string;
  /** Absolute package root. */
  packageRoot: string;
  /** tsconfig path relative to `packageRoot`; the declarations pass runs before rolldown when set. */
  tscProject?: string;
};

/** Arguments of {@link runTsc}. */
type RunTscOptions = {
  /** Package root that the project path is relative to. */
  cwd: string;
  /** tsconfig path relative to `cwd`. */
  project: string;
};

/**
 * Builds one package entry: wipes the output directory when asked, runs the TypeScript project when set,
 * then bundles with rolldown. Only the parameters are the caller's — the ordering of the passes, the
 * sourcemap rule and the executable bit are the same in every repository of the family.
 * @param options Bundle parameters of the caller.
 */
async function buildPackage({
  banner,
  cleanOutDir = 'all',
  codeSplitting = false,
  copyTypes = [],
  entry,
  external = [],
  outFile,
  packageRoot,
  tscProject,
}: BuildPackageOptions): Promise<void> {
  const outDir = path.dirname(outFile);
  if (cleanOutDir === 'all') {
    fs.rmSync(outDir, { force: true, recursive: true });
  }
  fs.mkdirSync(outDir, { recursive: true });

  if (tscProject !== undefined) {
    if (cleanOutDir === 'all') {
      // `tsc -b` trusts .tsbuildinfo and emits nothing when it considers the project current, so wiping
      // the output directory without the stamp leaves declarations missing from a green build.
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

  copyAmbientTypes(copyTypes, outDir, packageRoot);

  if (banner !== undefined && process.platform !== 'win32') {
    fs.chmodSync(outFile, 0o755);
  }
}

/**
 * Mirrors ambient declarations next to the bundle, keeping their path relative to `src`: a `dist/index.d.ts`
 * that references `dist/vendor/x.d.ts` breaks when the shadow is not carried along, and `tsc` drops `.d.ts`
 * inputs instead of emitting them.
 * @param copyTypes Absolute paths under `src`.
 * @param outDir Directory of the bundled file.
 * @param packageRoot Absolute package root.
 */
function copyAmbientTypes(copyTypes: string[], outDir: string, packageRoot: string): void {
  const sourceRoot = path.join(packageRoot, 'src');

  for (const source of copyTypes) {
    const target = path.join(outDir, path.relative(sourceRoot, source));

    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(source, target);
  }
}

/**
 * Runs the TypeScript compiler in build mode (`tsc -b`) against a project, resolving the `typescript` binary
 * from the install the caller can reach — package-manager agnostic, because the compiler is started through
 * `node` rather than a shim of one manager.
 *
 * Build mode walks the project's `references` first, so each package emits its dependency declarations before
 * itself: per-package builds stay order-independent and self-contained (usable from `prepublishOnly` or a
 * single `npm run build -w <pkg>`).
 * @param options Project to compile and the directory its path is relative to.
 */
function runTsc({ cwd, project }: RunTscOptions): void {
  const tscBin = createRequire(import.meta.url).resolve('typescript/bin/tsc');
  execFileSync(process.execPath, [tscBin, '-b', project], { cwd, stdio: 'inherit' });
}

export type { BuildPackageOptions, RunTscOptions };
export { buildPackage, runTsc };
