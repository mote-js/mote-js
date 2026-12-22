import fs from 'node:fs';

/**
 * The subset of `package.json` the conventions CLI reads. The index signature keeps every other
 * field (`scripts`, `version`, `overrides`, …) reachable without a cast, and the object written
 * back by `renew` is still the full parsed file — the type never filters data at runtime.
 */
type PackageJson = {
  [key: string]: unknown;
  bin?: Record<string, string> | string;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  name?: string;
  peerDependencies?: Record<string, string>;
  version?: string;
};

/**
 * Reads and parses a `package.json`.
 * @param filePath Absolute path to the manifest.
 * @returns The parsed manifest.
 */
function readPackageJson(filePath: string): PackageJson {
  const raw = fs.readFileSync(filePath, 'utf-8');
  return JSON.parse(raw) as PackageJson;
}

export type { PackageJson };
export { readPackageJson };
