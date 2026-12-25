#!/usr/bin/env node

import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { readInstalledVersion, refreshGeneratedFiles } from './helpers/installed-copy.js';
import { createLogger } from './helpers/log.js';
import { buildInstallCommand, buildUpdateCommands, detectPackageManager } from './helpers/package-manager.js';
import { checkPeerRanges, syncPeerDependencies } from './helpers/peer-sync.js';
import { readPackageJson } from './helpers/read-package-json.js';
import { syncPnpmWorkspace, syncVersions, syncWorkflowPnpmVersion } from './helpers/sync.js';
import { readWorkspaceNames } from './helpers/workspace-names.js';

const EXCLUDES = ['typescript'];
const USES_RE = /uses:\s+([\w-]+\/[\w.-]+)@([\w.-]+)/g;

const cwd = process.cwd();

/**
 * Raises `uses:` pins in `.github/workflows`, which costs one GitHub API request per line, so a host
 * opts in rather than pays it on every renew.
 */
const hasBumpActions = process.argv.includes('--actions');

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

async function main(): Promise<void> {
  const manager = detectPackageManager(cwd);
  // Версия копии до обновления: по ней решается, нужны ли производным файлам перегон.
  const installedBefore = readInstalledVersion(cwd);
  // Workspace pins live on the release ritual: `--latest` would overwrite them with the registry
  // newest, and a pin no longer matching the workspace version breaks the local link.
  const workspaceNames = readWorkspaceNames(cwd);
  const updateCommands = buildUpdateCommands(manager, {
    dependencies: listDependencyNames(pkg.dependencies).filter((name) => !workspaceNames.has(name)),
    devDependencies: listDependencyNames(pkg.devDependencies).filter((name) => !workspaceNames.has(name)),
  });

  if (updateCommands.length > 0) {
    log(`Updating dependencies with ${manager}…`);
    for (const command of updateCommands) {
      execSync(command, { cwd, stdio: 'inherit' });
    }
  }

  syncPeerDependencies(cwd);
  syncVersions(cwd);
  syncPnpmWorkspace(cwd);

  if (manager === 'pnpm') {
    const localMajor = readLocalPnpmMajor();
    if (localMajor === null) {
      warn('pnpm --version reported nothing, the CI pnpm pin is left alone');
    } else {
      syncWorkflowPnpmVersion(cwd, localMajor);
    }
  }

  if (hasBumpActions) {
    await updateGitHubActions();
  }

  log('Installing dependencies…');
  execSync(buildInstallCommand(manager), { cwd, stdio: 'inherit' });

  // `prepare` менеджер запускает не на каждой установке, а общий контракт живёт в установленной копии:
  // если копия сменилась, производные файлы перегоняются ею же, иначе репозиторий остаётся с текстом
  // прежнего выпуска (`AGENTS.md` сортера пережил подъём 0.5.2 не перегнанным).
  refreshGeneratedFiles(cwd, installedBefore);

  checkPeerRanges(cwd);

  log('Renew complete!');
}

/**
 * The pnpm major installed locally: the lockfile in the repository was written by it, and CI reads
 * that same lockfile back.
 * @returns The major as a number, or null when pnpm reported nothing parsable.
 */
function readLocalPnpmMajor(): null | number {
  try {
    const output = execSync('pnpm --version', { cwd, encoding: 'utf-8' }).split('\n')[0]?.trim() ?? '';
    const major = Number.parseInt(output, 10);
    return Number.isNaN(major) ? null : major;
  } catch {
    return null;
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

await main();
