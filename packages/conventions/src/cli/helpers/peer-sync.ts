import fs from 'node:fs';
import path from 'node:path';

import { createLogger } from './log.js';
import { readPackageJson } from './read-package-json.js';
import { isExactVersion } from './version.js';

/** One comparator of a range: the operator, empty for an exact pin, and the version it bounds. */
const CLAUSE_RE = /^(>=|<=|>|<|\^|~|=)?v?(\d+)(?:\.(\d+))?(?:\.(\d+))?/u;

const log = createLogger('renew');
const warn = createLogger('renew', 'warn');

/**
 * Reports a dependency version that falls outside the peer range the same manifest declares.
 *
 * `renew` raises every dependency to its newest release and the bump does not stop at a peer ceiling,
 * so the violation surfaces here rather than in a consumer's install.
 * @param cwd Host repository root.
 * @returns Nothing; warns once per violated range.
 */
function checkPeerRanges(cwd: string): void {
  const pkgPath = path.join(cwd, 'package.json');

  if (!fs.existsSync(pkgPath)) {
    return;
  }

  const pkg = readPackageJson(pkgPath);

  for (const [name, range] of Object.entries(pkg.peerDependencies ?? {})) {
    const version = pkg.dependencies?.[name] ?? pkg.devDependencies?.[name];

    if (version !== undefined && !isCoveredByRange(version, range)) {
      warn(`${name}: ${version} is outside the peer range "${range}"`);
    }
  }
}

/**
 * Compares two versions component by component.
 * @param left First version.
 * @param right Second version.
 * @returns A negative number, zero or a positive one.
 */
function compareVersions(left: [number, number, number], right: [number, number, number]): number {
  for (let index = 0; index < left.length; index++) {
    const a = left[index] ?? 0;
    const b = right[index] ?? 0;

    if (a !== b) {
      return a > b ? 1 : -1;
    }
  }

  return 0;
}

/**
 * Compares a version against a single clause of a range.
 * @param version Version as the manifest declares it.
 * @param clause One whitespace-separated token of the range.
 * @returns True when the version is covered by the clause.
 */
function isCoveredByClause(version: string, clause: string): boolean {
  const match = CLAUSE_RE.exec(clause);

  if (!match) {
    return true;
  }

  const [, operator = '', major = '0', minor, patch] = match;
  const current = parseVersion(version);
  const target: [number, number, number] = [Number(major), Number(minor ?? 0), Number(patch ?? 0)];
  const comparison = compareVersions(current, target);

  switch (operator) {
    case '<':
      return comparison < 0;
    case '<=':
      return comparison <= 0;
    case '>':
      return comparison > 0;
    case '>=':
      return comparison >= 0;
    // `^` and `~` reduce to a major match, and to a major plus minor for `~`: enough for a warning.
    case '^':
      return comparison >= 0 && current[0] === target[0];
    case '~':
      return comparison >= 0 && current[0] === target[0] && current[1] === target[1];
    default:
      return comparison === 0;
  }
}

/**
 * The minimal range check the warning pass answers with: `>=`, `>`, `<=`, `<`, `^`, `~`, an exact
 * version or `*`. A clause of an unrecognized shape counts as satisfied, so the pass never invents one.
 * @param version Version as the manifest declares it.
 * @param range Peer range as the manifest declares it.
 * @returns True when the version passes every clause of the range.
 */
function isCoveredByRange(version: string, range: string): boolean {
  const clauses = range
    .trim()
    .split(/\s+/)
    .filter((clause) => clause !== '');

  if (clauses.length === 0 || clauses.includes('*')) {
    return true;
  }

  return clauses.every((clause) => isCoveredByClause(version, clause));
}

/**
 * Splits a version into numeric components; a component the version does not carry counts as zero.
 * @param version Version to split.
 * @returns Major, minor and patch.
 */
function parseVersion(version: string): [number, number, number] {
  const [major = 0, minor = 0, patch = 0] = version.split('.').map((part) => Number.parseInt(part, 10) || 0);

  return [major, minor, patch];
}

/**
 * Copies devDependency versions into the peerDependencies that already hold an exact pin, which is how
 * a toolkit keeps the peer floors of its published contract honest with what it is built against.
 *
 * A peer declaring a range keeps it. Mirroring an exact version over `>=8.0.0 <9` would narrow the
 * contract the package publishes, and the range is a decision the host wrote on purpose.
 * @param cwd Host repository root.
 * @returns Nothing; writes the manifest back when a peer entry changed.
 */
function syncPeerDependencies(cwd: string): void {
  const pkgPath = path.join(cwd, 'package.json');

  if (!fs.existsSync(pkgPath)) {
    return;
  }

  const current = readPackageJson(pkgPath);
  const { devDependencies, peerDependencies } = current;

  if (!devDependencies || !peerDependencies) {
    return;
  }

  let isChanged = false;

  for (const name of Object.keys(peerDependencies)) {
    // `eslint` stays out: its dev pin and its peer floor answer different questions.
    if (name === 'eslint') {
      continue;
    }

    const peerVersion = peerDependencies[name];
    const devVersion = devDependencies[name];

    if (!peerVersion || !devVersion || peerVersion === devVersion || !isExactVersion(peerVersion)) {
      continue;
    }

    peerDependencies[name] = devVersion;
    isChanged = true;
  }

  if (isChanged) {
    fs.writeFileSync(pkgPath, `${JSON.stringify(current, null, '\t')}\n`);
    log('peerDependencies synced from devDependencies');
  }
}

export { checkPeerRanges, syncPeerDependencies };
