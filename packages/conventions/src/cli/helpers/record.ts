/**
 * Narrows an unknown manifest field to a plain object: arrays and `null` answer `typeof` as `object` too, and a
 * field written as a list must not be read as a block of settings.
 * @param value Field read from a parsed manifest.
 * @returns Whether the value can be indexed as a settings block.
 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export { isRecord };
