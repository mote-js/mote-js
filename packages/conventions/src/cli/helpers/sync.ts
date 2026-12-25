import fs from 'node:fs';
import path from 'node:path';

import { createLogger } from './log.js';
import { type PackageJson, readPackageJson } from './read-package-json.js';
import { toVersionSegment } from './version.js';

/** One `minimumReleaseAgeExclude` entry, parsed into the parts the sync works with. */
type ExcludeEntry = { dash: string; name: string; quote: string; version: string };

/** The quote style a YAML list writes its scalars in. */
type QuoteStyle = "'" | '"';

const BIOME_SCHEMA_RE = /(\$schema"\s*:\s*"https:\/\/biomejs\.dev\/schemas\/)[^/"]+(\/schema\.json")/;

/** One `minimumReleaseAgeExclude` entry: the dash with its indentation, an optional quote, `name@version`. */
const EXCLUDE_LINE_RE = /^(\s*-\s*)(["']?)([^"']*)\2\s*$/u;

/** The `version:` pin under `pnpm/action-setup`: the prefix keeps the indentation, the digits are the major. */
const PNPM_PIN_RE = /(uses:\s+pnpm\/action-setup@[^\n]*\n\s+with:\s*\n\s+version:\s*)(\d+)/u;

const log = createLogger('sync');
const warn = createLogger('sync', 'warn');

/**
 * Builds the replacement of an exclude entry: the declared version, wrapped in the quote style the
 * list already uses when the entry arrived unquoted.
 * @param entry Parsed exclude entry.
 * @param pkg Manifest carrying the declared ranges.
 * @param dominantQuote Quote style the list predominantly uses.
 * @returns The rewritten line, or null when nothing about the entry changes.
 */
function buildRewrittenExcludeEntry(entry: ExcludeEntry, pkg: PackageJson, dominantQuote: QuoteStyle): null | string {
  const declared = readVersion(pkg, entry.name);
  if (!declared) {
    return null;
  }
  const version = toVersionSegment(declared);
  if (version === entry.version) {
    return null;
  }
  // pnpm's own lines arrive unquoted; a scoped name without quotes breaks the YAML read.
  const quote = !entry.quote && entry.name.startsWith('@') ? dominantQuote : entry.quote;
  return `${entry.dash}${quote}${entry.name}@${version}${quote}`;
}

/**
 * Counts the quote styles of the exclude entries and names the dominant one; an all-unquoted list
 * falls back to single quotes.
 * @param lines Workspace file lines.
 * @returns The quote style the list predominantly uses.
 */
function countQuoteStyles(lines: string[]): QuoteStyle {
  let doubleQuoteCount = 0;
  let quoteTally = 0;
  let isInExcludes = false;
  for (const line of lines) {
    // A top-level key closes the block, so only the indented entries of the list qualify.
    if (/^\S/.test(line)) {
      isInExcludes = line.startsWith('minimumReleaseAgeExclude:');
      continue;
    }
    if (!isInExcludes) {
      continue;
    }
    const match = EXCLUDE_LINE_RE.exec(line);
    if (!match) {
      continue;
    }
    quoteTally += 1;
    if (match[2] === '"') {
      doubleQuoteCount += 1;
    }
  }
  return quoteTally > 0 && doubleQuoteCount * 2 >= quoteTally ? '"' : "'";
}

/**
 * Parses one exclude entry line into its parts; the last `@` splits the name from the version, so a
 * scoped name keeps its first one.
 * @param line Workspace file line.
 * @returns The entry parts, or null when the line is not an exclude entry.
 */
function readExcludeEntry(line: string): ExcludeEntry | null {
  const match = EXCLUDE_LINE_RE.exec(line);
  if (!match) {
    return null;
  }
  const value = match[3] ?? '';
  const separator = value.lastIndexOf('@');
  if (separator <= 0) {
    return null;
  }
  return {
    dash: match[1] ?? '',
    name: value.slice(0, separator),
    quote: match[2] ?? '',
    version: value.slice(separator + 1),
  };
}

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
 * Points the `minimumReleaseAgeExclude` pins of a pnpm workspace at the versions the manifest declares.
 * An entry naming a version the manifest no longer carries stops exempting anything, and the exemption
 * is silent: the package simply re-enters the release-age window.
 * pnpm appends its own lines unquoted, and YAML reads an unquoted scalar starting with `@` as an error,
 * so a rewritten entry beginning with `@` is wrapped in the quote style the list already uses.
 * @param cwd Host repository root.
 * @returns Nothing; rewrites `pnpm-workspace.yaml` when a pin changed.
 */
function syncPnpmWorkspace(cwd: string): void {
  const workspacePath = path.join(cwd, 'pnpm-workspace.yaml');
  const pkgPath = path.join(cwd, 'package.json');
  if (!fs.existsSync(workspacePath) || !fs.existsSync(pkgPath)) {
    return;
  }
  const pkg = readPackageJson(pkgPath);
  const lines = fs.readFileSync(workspacePath, 'utf-8').split('\n');
  const dominantQuote = countQuoteStyles(lines);
  let isChanged = false;
  let isInExcludes = false;
  const updated: string[] = [];

  for (const line of lines) {
    if (/^\S/.test(line)) {
      isInExcludes = line.startsWith('minimumReleaseAgeExclude:');
      updated.push(line);
      continue;
    }
    const entry = isInExcludes ? readExcludeEntry(line) : null;
    const rewritten = entry ? buildRewrittenExcludeEntry(entry, pkg, dominantQuote) : null;
    if (!rewritten) {
      updated.push(line);
      continue;
    }
    isChanged = true;
    updated.push(rewritten);
  }

  if (isChanged) {
    fs.writeFileSync(workspacePath, updated.join('\n'));
    log('pnpm-workspace.yaml exclude pins synced');
  }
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
 * Raises the pnpm major `.github/workflows` pins through `pnpm/action-setup` to the major installed
 * locally — the pnpm that wrote the lockfile CI reads back.
 * The pin only moves upward: a workflow ahead of the local major is reported, not rewritten.
 * @param cwd Host repository root.
 * @param localMajor Major of the locally installed pnpm.
 * @returns Nothing; rewrites a workflow file when its major was behind.
 */
function syncWorkflowPnpmVersion(cwd: string, localMajor: number): void {
  const workflowsDir = path.join(cwd, '.github', 'workflows');
  if (!fs.existsSync(workflowsDir)) {
    return;
  }
  for (const file of fs.readdirSync(workflowsDir)) {
    if (!file.endsWith('.yml') && !file.endsWith('.yaml')) {
      continue;
    }
    const filePath = path.join(workflowsDir, file);
    const source = fs.readFileSync(filePath, 'utf-8');
    const match = PNPM_PIN_RE.exec(source);
    if (!match) {
      if (source.includes('pnpm/action-setup')) {
        warn(`${file}: pnpm/action-setup has no "version:" pin, skipping`);
      }
      continue;
    }
    const ciMajor = Number(match[2]);
    if (ciMajor === localMajor) {
      log(`${file}: pnpm ${ciMajor} up to date`);
      continue;
    }
    if (ciMajor > localMajor) {
      warn(`${file}: CI pins pnpm ${ciMajor}, local is ${localMajor}, pin left alone`);
      continue;
    }
    fs.writeFileSync(filePath, source.replace(PNPM_PIN_RE, `${match[1] ?? ''}${localMajor}`));
    log(`${file}: pnpm ${ciMajor} -> ${localMajor}`);
  }
}

export { syncPnpmWorkspace, syncVersions, syncWorkflowPnpmVersion };
