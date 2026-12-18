import fs from 'node:fs';
import path from 'node:path';

/** Dependency sections `renew` walks, so a bump cannot move a name into another section. */
type DependencyGroups = { dependencies: string[]; devDependencies: string[] };

/** Managers the CLI knows how to drive, read off the lockfile the repository carries. */
type PackageManager = 'bun' | 'npm' | 'pnpm' | 'yarn';

/** Lockfiles probed in this order; the first hit names the manager of the repository. */
const LOCKFILES: { manager: PackageManager; names: string[] }[] = [
  { manager: 'bun', names: ['bun.lock', 'bun.lockb'] },
  { manager: 'npm', names: ['npm-shrinkwrap.json', 'package-lock.json'] },
  { manager: 'pnpm', names: ['pnpm-lock.yaml'] },
  { manager: 'yarn', names: ['yarn.lock'] },
];

/**
 * The install step, spelled the same way on every manager the CLI supports.
 * @param manager Manager detected for the repository.
 * @returns Shell command.
 */
function buildInstallCommand(manager: PackageManager): string {
  return `${manager} install`;
}

/**
 * Runs a manifest script: npm requires the `run` word, the other managers take the script name alone.
 * @param manager Manager detected for the repository.
 * @param script Script name inside `package.json`.
 * @returns Shell command.
 */
function buildRunScriptCommand(manager: PackageManager, script: string): string {
  return manager === 'npm' ? `npm run ${script}` : `${manager} ${script}`;
}

/**
 * Commands that raise every dependency to its newest release, keeping each name in the section that
 * already owns it: npm runs the two sections apart, the other managers resolve the section themselves.
 * @param manager Manager detected for the repository.
 * @param groups Names per dependency section.
 * @returns Shell commands to run in order, empty when there is nothing to bump.
 */
function buildUpdateCommands(manager: PackageManager, groups: DependencyGroups): string[] {
  const { dependencies, devDependencies } = groups;
  const names = [...dependencies, ...devDependencies];
  if (names.length === 0) {
    return [];
  }
  const joined = names.join(' ');
  switch (manager) {
    case 'bun': {
      return [`bun update --latest ${joined}`];
    }
    case 'pnpm': {
      return [`pnpm update --latest ${joined}`];
    }
    case 'yarn': {
      return [`yarn upgrade ${toLatestSpecifiers(names)}`];
    }
    default: {
      const commands: string[] = [];
      if (dependencies.length > 0) {
        commands.push(`npm install --save-prod ${toLatestSpecifiers(dependencies)}`);
      }
      if (devDependencies.length > 0) {
        commands.push(`npm install --save-dev ${toLatestSpecifiers(devDependencies)}`);
      }
      return commands;
    }
  }
}

/**
 * Picks the package manager out of the lockfile the repository carries, defaulting to npm when the
 * tree holds none. The CLI is written for pnpm-based repositories but must not assume one: a host on
 * npm workspaces would otherwise fail on a binary it never installed.
 * @param cwd Repository root.
 * @returns The manager whose commands the CLI should build.
 */
function detectPackageManager(cwd: string): PackageManager {
  for (const { manager, names } of LOCKFILES) {
    if (names.some((name) => fs.existsSync(path.join(cwd, name)))) {
      return manager;
    }
  }
  return 'npm';
}

/**
 * Names every listed package with the `@latest` tag, which is how npm and yarn ask for a bump.
 * @param names Package names.
 * @returns Specifiers ready to be joined into one command.
 */
function toLatestSpecifiers(names: string[]): string {
  return names.map((name) => `${name}@latest`).join(' ');
}

export type { DependencyGroups, PackageManager };
export { buildInstallCommand, buildRunScriptCommand, buildUpdateCommands, detectPackageManager };
