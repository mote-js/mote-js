#!/usr/bin/env node

import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { createLogger } from './helpers/log.js';
import { buildInstallCommand, buildUpdateCommands, detectPackageManager } from './helpers/package-manager.js';
import { readPackageJson } from './helpers/read-package-json.js';
import { syncVersions } from './helpers/sync.js';

const EXCLUDES = ['typescript'];
const USES_RE = /uses:\s+([\w-]+\/[\w.-]+)@([\w.-]+)/g;

const cwd = process.cwd();

const isSelf = process.argv.includes('--self');
const log = createLogger('renew');
const pkgPath = path.join(cwd, 'package.json');
const pkg = readPackageJson(pkgPath);
const warn = createLogger('renew', 'warn');

/**
 * Latest published release of a GitHub repository, shaped the way the workflow file uses it.
 * @param repo `owner/name` as written in a `uses:` line.
 * @returns The tag to pin, or null when GitHub did not answer with one.
 */
async function getLatestVersion(repo: string): Promise<null | string> {
  try {
    const response = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
      headers: { Accept: 'application/vnd.github.v3+json' },
    });
    if (!response.ok) {
      return null;
    }
    const data = (await response.json()) as { tag_name?: string };
    const latestTag = data.tag_name;
    if (!latestTag) {
      return null;
    }
    if (repo.startsWith('actions/')) {
      return `v${latestTag.replace(/^v/, '').split('.')[0]}`;
    }
    return latestTag;
  } catch {
    warn(`Failed to fetch latest version for ${repo}`);
    return null;
  }
}

/**
 * Names of a dependency section, minus the ones `renew` never touches.
 * @param section Manifest section, absent when the host declares nothing there.
 * @returns Package names in declaration order.
 */
function listDependencyNames(section: Record<string, string> | undefined): string[] {
  return Object.keys(section ?? {}).filter((name) => !EXCLUDES.includes(name));
}

/**
 * Copies devDependency ranges into the matching peerDependencies, which is how the toolkit keeps
 * its own peer floors honest with what it is built against.
 * @returns Nothing; writes the manifest back when a range changed.
 */
function syncPeerDependencies(): void {
  const current = readPackageJson(pkgPath);
  const { devDependencies, peerDependencies } = current;
  if (!devDependencies || !peerDependencies) {
    return;
  }
  let isChanged = false;
  for (const name of Object.keys(peerDependencies)) {
    if (name === 'eslint') {
      continue;
    }
    const devVersion = devDependencies[name];
    if (devVersion && peerDependencies[name] !== devVersion) {
      peerDependencies[name] = devVersion;
      isChanged = true;
    }
  }
  if (isChanged) {
    fs.writeFileSync(pkgPath, `${JSON.stringify(current, null, '\t')}\n`);
    log('peerDependencies synced from devDependencies');
  }
}

/**
 * Rewrites every pinned `uses:` reference in a workflow to its current release.
 * @param content Workflow text.
 * @returns The same text with updated tags, untouched when nothing newer exists.
 */
async function updateActionVersions(content: string): Promise<string> {
  let result = content;
  USES_RE.lastIndex = 0;
  let match;
  while ((match = USES_RE.exec(content)) !== null) {
    const [, repo, currentVersion] = match;
    if (!repo || !currentVersion) {
      continue;
    }
    const newVersion = await getLatestVersion(repo);
    if (newVersion && newVersion !== currentVersion) {
      result = result.replace(`${repo}@${currentVersion}`, `${repo}@${newVersion}`);
      log(`  ${repo}: ${currentVersion} → ${newVersion}`);
    }
  }
  return result;
}

async function updateGitHubActions(): Promise<void> {
  const workflowsDir = path.join(cwd, '.github', 'workflows');
  if (!fs.existsSync(workflowsDir)) {
    return;
  }
  const files = fs.readdirSync(workflowsDir).filter((file) => file.endsWith('.yml') || file.endsWith('.yaml'));
  for (const file of files) {
    const filePath = path.join(workflowsDir, file);
    const content = fs.readFileSync(filePath, 'utf-8');
    const updated = await updateActionVersions(content);
    if (content === updated) {
      log(`${file} up to date`);
      continue;
    }
    fs.writeFileSync(filePath, updated);
    log(`${file} updated`);
  }
}

async function main(): Promise<void> {
  const manager = detectPackageManager(cwd);
  const updateCommands = buildUpdateCommands(manager, {
    dependencies: listDependencyNames(pkg.dependencies),
    devDependencies: listDependencyNames(pkg.devDependencies),
  });

  if (updateCommands.length > 0) {
    log(`Updating dependencies with ${manager}…`);
    for (const command of updateCommands) {
      execSync(command, { cwd, stdio: 'inherit' });
    }
  }

  syncPeerDependencies();
  syncVersions(cwd);

  if (isSelf) {
    await updateGitHubActions();
  }

  log('Installing dependencies…');
  execSync(buildInstallCommand(manager), { cwd, stdio: 'inherit' });

  log('Renew complete!');
}

await main();
