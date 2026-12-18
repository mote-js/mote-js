import fs from 'node:fs';
import path from 'node:path';

import { createLogger } from './log.js';
import { type PackageJson, readPackageJson } from './read-package-json.js';

const BIOME_SCHEMA_RE = /(\$schema"\s*:\s*"https:\/\/biomejs\.dev\/schemas\/)[^/"]+(\/schema\.json")/;

const log = createLogger('sync');
const warn = createLogger('sync', 'warn');

/**
 * Reads a dependency range out of the manifest, whichever section declares it.
 * @param pkg Parsed manifest.
 * @param name Package name to look up.
 * @returns The declared range, when the package is a dependency at all.
 */
function readVersion(pkg: PackageJson, name: string): string | undefined {
  return pkg.dependencies?.[name] ?? pkg.devDependencies?.[name] ?? pkg.peerDependencies?.[name];
}

/**
 * Points the biome `$schema` at the installed biome version.
 * @param source Current `biome.json` text.
 * @param version Range declared in the manifest, version segment taken from it.
 * @returns The rewritten text, unchanged when there is no schema URL to rewrite.
 */
function syncBiomeSchema(source: string, version: string): string {
  if (!BIOME_SCHEMA_RE.test(source)) {
    warn('biome.json: $schema not found, skipping');
    return source;
  }
  return source.replace(
    BIOME_SCHEMA_RE,
    (_match, prefix: string, suffix: string): string => `${prefix}${version}${suffix}`,
  );
}

/**
 * Syncs generated tooling configs with the dependency versions of the host package.
 * @param cwd Host repository root.
 * @returns Nothing; the work is a conditional rewrite of `biome.json`.
 */
function syncVersions(cwd: string): void {
  const pkgPath = path.join(cwd, 'package.json');
  const biomeJsonPath = path.join(cwd, 'biome.json');
  if (!fs.existsSync(pkgPath)) {
    warn(`package.json not found: ${pkgPath}`);
    return;
  }
  const pkg = readPackageJson(pkgPath);
  const biomeVersion = readVersion(pkg, '@biomejs/biome');
  if (!biomeVersion) {
    return;
  }
  const biomeStat = fs.lstatSync(biomeJsonPath, { throwIfNoEntry: false });
  if (!biomeStat) {
    return;
  }
  if (biomeStat.isSymbolicLink()) {
    log('biome.json is a symlink, skipping');
    return;
  }
  const source = fs.readFileSync(biomeJsonPath, 'utf-8');
  const updated = syncBiomeSchema(source, toVersionSegment(biomeVersion));
  if (updated !== source) {
    fs.writeFileSync(biomeJsonPath, updated);
    log('biome.json $schema synced');
  }
}

/**
 * The bare version a range declares: the schema URL of `biome.json` wants `2.6.10`, while a declared range
 * carries comparators (`^2.6.0`, `>=2.0.0 <3`) — a peer section is full of them.
 * @param range Dependency range as written in the manifest.
 * @returns The first version the range mentions, or the range itself when it names none.
 */
function toVersionSegment(range: string): string {
  return range.match(/\d+(?:\.\d+)*/u)?.[0] ?? range;
}

export { syncVersions };
