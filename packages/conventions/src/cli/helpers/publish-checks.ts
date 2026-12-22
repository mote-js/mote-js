/** Registry-style specs start with a digit, a comparator, or a wildcard; `link:`, `file:` and `workspace:` do not. */
const REGISTRY_SPEC_RE = /^[~^0-9*><=]/u;

/**
 * Tells a registry dependency spec from a local path: the publish workflow publishes from the
 * workspace context (`npm publish -w`), so a `link:`/`file:`/`workspace:` spec would freeze the
 * consumer on whatever the repository layout happens to be.
 * @param spec Version spec as written in a manifest.
 * @returns True when the spec names the registry.
 */
function isRegistrySpec(spec: string): boolean {
  return REGISTRY_SPEC_RE.test(spec);
}

/**
 * Compares two bare versions major-first: the publish gate ships a package only when its local
 * version is strictly ahead of the registry.
 * @param local Version declared in the manifest.
 * @param remote Version npm reports (or `0.0.0` for an unpublished package).
 * @returns True when `local` is strictly greater than `remote`.
 */
function isVersionAhead(local: string, remote: string): boolean {
  const a = local.split('.').map(Number);
  const b = remote.split('.').map(Number);
  for (let i = 0; i < 3; i += 1) {
    const left = a[i] ?? 0;
    const right = b[i] ?? 0;
    if (left > right) {
      return true;
    }
    if (left < right) {
      return false;
    }
  }
  return false;
}

export { isRegistrySpec, isVersionAhead };
