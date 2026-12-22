#!/usr/bin/env node

import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { createLogger } from './helpers/log.js';
import { isRegistrySpec, isVersionAhead } from './helpers/publish-checks.js';
import { readPackageJson } from './helpers/read-package-json.js';

import type { PackageJson } from './helpers/read-package-json.js';

const cwd = process.cwd();
const error = createLogger('publish', 'error');

/** The command never publishes: the publish gate lives in CI, with provenance and the token. */
const isDryRun = process.argv.includes('--dry-run');

const log = createLogger('publish');

/**
 * The registry version of a package, as `npm view` reports it.
 * @param name Package name to ask the registry about.
 * @returns The version string, or null when the registry did not answer (unpublished or offline).
 */
function fetchRegistryVersion(name: string): null | string {
  try {
    return execSync(`npm view "${name}" version`, { cwd, encoding: 'utf-8' }).trim();
  } catch {
    return null;
  }
}

/**
 * Refuses the publish gate's first rule: every dependency and peer of a published package names
 * the registry, so `npm publish -w` never freezes a consumer on a local path.
 * @param manifest The manifest to check.
 * @returns The offending `name -> spec` pairs, empty when the gate passes.
 */
function findLocalSpecs(manifest: PackageJson): string[] {
  const specs = { ...manifest.dependencies, ...manifest.peerDependencies };
  return Object.entries(specs)
    .filter(([, spec]) => !isRegistrySpec(spec))
    .map(([name, spec]) => `${manifest.name} -> ${name} -> ${spec}`);
}

/**
 * Manifests of the workspaces the root declares: the workspaces field names glob roots
 * (`packages/*`), and the gate reads every manifest under them.
 * @returns Manifest paths in the order the workspaces field lists them.
 */
function listWorkspaceManifests(): string[] {
  const root = readPackageJson(path.join(cwd, 'package.json'));
  const globs = (root.workspaces as string[] | undefined) ?? [];
  const manifests: string[] = [];
  for (const glob of globs) {
    const rootDir = glob.split('/')[0] ?? '';
    const dir = path.join(cwd, rootDir);
    if (!rootDir || !fs.existsSync(dir)) {
      continue;
    }
    for (const entry of fs.readdirSync(dir)) {
      const manifestPath = path.join(dir, entry, 'package.json');
      if (fs.existsSync(manifestPath)) {
        manifests.push(manifestPath);
      }
    }
  }
  return manifests;
}

function main(): void {
  if (isDryRun) {
    log('dry-run: preview only, nothing is published');
  }

  let bad = 0;
  for (const manifestPath of listWorkspaceManifests()) {
    const manifest = readPackageJson(manifestPath);
    // Private workspaces and manifests without a name never reach the registry; the gate reads
    // only the packages the publish loop iterates.
    if (manifest.private || !manifest.name) {
      continue;
    }

    for (const line of findLocalSpecs(manifest)) {
      error(`non-registry dependency: ${line}`);
      bad += 1;
    }

    const remote = fetchRegistryVersion(manifest.name);
    const local = manifest.version ?? '';
    if (remote === null) {
      log(`${manifest.name}@${local} → would publish (not on npm yet)`);
    } else if (isVersionAhead(local, remote)) {
      log(`${manifest.name}@${local} → would publish (npm has ${remote})`);
    } else {
      log(`${manifest.name}@${local} → skip (npm has ${remote})`);
    }
  }

  if (bad > 0) {
    error('local dependency specs block the publish');
    process.exit(1);
  }

  log('done');
}

main();
