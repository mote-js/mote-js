/** A bare version a manifest pin writes, prerelease and build suffix included. */
const EXACT_VERSION_RE = /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/u;

/**
 * Tells an exact pin from a range: `1.2.3` names one version, `^1.2.3` and `>=1.0.0 <2` do not.
 * @param spec Version spec as written in a manifest.
 * @returns True when the spec carries no comparators.
 */
function isExactVersion(spec: string): boolean {
  return EXACT_VERSION_RE.test(spec);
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

export { isExactVersion, toVersionSegment };
