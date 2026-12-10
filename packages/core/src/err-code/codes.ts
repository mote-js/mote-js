/**
 * The error code registry.
 *
 * What is promised to the outside is the code, not the text: `err.code` is stable and ends up in
 * log snapshots, the wording changes without touching the code style and allows translation. The
 * throw site passes data only — the text comes from here.
 *
 * Texts are English: the package is public, and a message reaches the user's console long before
 * any documentation is translated. Translation is a documentation layer, not a registry layer.
 *
 * Code names: `E_` + upper case, underscore separated. A new code is added here together with the
 * throw that uses it; in release notes a code is a string and is never renamed.
 */
export const ERROR_MESSAGES = {
  E_CYCLE_DETECTED: 'circular dependency: a computation reads itself through its dependency chain',
  E_EFFECT_LOOP: 'effect keeps writing to something it depends on: the update queue never settles',
  E_NO_OWNER: 'onCleanup was called outside a computation and outside a scope: there is nothing to attach cleanup to',
  E_DISPOSED: 'access to a disposed scope',
  E_INTERNAL: 'internal framework error',
} as const;

/** An error code from the registry. */
export type MoteErrorCode = keyof typeof ERROR_MESSAGES;

/** "Is this one of our codes" without importing the class: strings arrive from logs and from serialization. */
export function isMoteErrorCode(value: unknown): value is MoteErrorCode {
  return typeof value === 'string' && Object.hasOwn(ERROR_MESSAGES, value);
}
