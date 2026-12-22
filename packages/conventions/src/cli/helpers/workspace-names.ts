import fs from 'node:fs';
import path from 'node:path';

/**
 * Resolves one workspace pattern to the manifest files of its members: `packages/*` enumerates the
 * directories under `packages/`, a pattern without a glob names the directory itself.
 * @param cwd Repository root.
 * @param pattern Workspace pattern as the workspace file or the manifest writes it.
 * @returns Manifest paths, empty when the pattern resolves to nothing on disk.
 */
function patternManifestPaths(cwd: string, pattern: string): string[] {
  const globIndex = pattern.indexOf('*');
  if (globIndex === -1) {
    const manifestPath = path.join(cwd, pattern, 'package.json');
    return fs.existsSync(manifestPath) ? [manifestPath] : [];
  }
  const basePath = path.join(cwd, pattern.slice(0, globIndex));
  if (!fs.existsSync(basePath)) {
    return [];
  }
  const suffix = pattern.slice(globIndex + 1);
  const paths: string[] = [];
  for (const entry of fs.readdirSync(basePath, { withFileTypes: true })) {
    if (!entry.isDirectory() || !entry.name.endsWith(suffix)) {
      continue;
    }
    const manifestPath = path.join(basePath, entry.name, 'package.json');
    if (fs.existsSync(manifestPath)) {
      paths.push(manifestPath);
    }
  }
  return paths;
}

/**
 * Collects the names of the workspace packages, read off each member manifest.
 * @param cwd Repository root.
 * @returns Workspace package names, empty when the repository declares no workspace.
 */
function readWorkspaceNames(cwd: string): Set<string> {
  const names = new Set<string>();
  for (const pattern of readWorkspacePatterns(cwd)) {
    for (const manifestPath of patternManifestPaths(cwd, pattern)) {
      const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8')) as { name?: string };
      if (manifest.name) {
        names.add(manifest.name);
      }
    }
  }
  return names;
}

/**
 * Reads the workspace patterns of the repository: `pnpm-workspace.yaml` leads, the manifest `workspaces`
 * field is the npm-shaped fallback.
 * @param cwd Repository root.
 * @returns Patterns in declaration order, empty when the repository declares no workspace.
 */
function readWorkspacePatterns(cwd: string): string[] {
  const workspacePath = path.join(cwd, 'pnpm-workspace.yaml');
  if (fs.existsSync(workspacePath)) {
    const source = fs.readFileSync(workspacePath, 'utf-8');
    const block = source.match(/^packages:\s*\n((?:[ \t]+-[^\n]*\n?)+)/mu)?.[1] ?? '';
    return block
      .split('\n')
      .map((line) => line.replace(/^\s*-\s*/, '').trim())
      .filter((line) => line.length > 0);
  }
  const pkgPath = path.join(cwd, 'package.json');
  if (!fs.existsSync(pkgPath)) {
    return [];
  }
  const manifest = JSON.parse(fs.readFileSync(pkgPath, 'utf-8')) as { workspaces?: string[] | { packages?: string[] } };
  const { workspaces } = manifest;
  if (Array.isArray(workspaces)) {
    return workspaces;
  }
  return workspaces?.packages ?? [];
}

export { readWorkspaceNames };
