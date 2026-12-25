import fs from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { readPackageJson } from './read-package-json.js';

/**
 * Locates the executable of a tool the host installs as its own dependency, so the CLI drives the version the
 * host's lockfile pins rather than whatever a shell profile puts on `PATH`. Spawning `node <script>` is also
 * the only form that works on Windows without a shell to interpret the `.cmd` shim.
 * @param packageName Package whose manifest names the bin.
 * @param binName Key of the manifest's `bin` field, defaulting to the package name.
 * @returns Absolute path to the bin script, or the bare name when the package is not installed here — a caller
 * then either tries `PATH` or reports the tool as missing, instead of running a path into an absent folder.
 */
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

export { resolvePkgBin };
