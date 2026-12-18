import { ERROR_MESSAGES, isMoteErrorCode } from './codes.js';

import type { MoteErrorCode } from './codes.js';

/** Error data exists for the message and for debugging only; branching on it is not planned. */
export type MoteErrorDetails = Record<string, unknown>;

/**
 * A framework error. Branch on the `code` field:
 *
 * ```ts
 * try { ... } catch (err) {
 *   if (isMoteError(err) && err.code === 'E_CYCLE_DETECTED') ...
 * }
 * ```
 *
 * The message starts with the code, so it stays readable in a log line, where the class is gone.
 */
export class MoteError extends Error {
  /** A code from the registry. The type is strict, but the value can still come from plain JS — see `readMessage`. */
  readonly code: MoteErrorCode;
  /** Context of the throw: signal names, depth, node. Not part of the branching. */
  readonly details: MoteErrorDetails | undefined;

  constructor(code: MoteErrorCode, details?: MoteErrorDetails, options?: { cause?: unknown }) {
    super(formatMessage(code, details), options);
    this.name = 'MoteError';
    this.code = code;
    this.details = details;
  }
}

/** A narrow check for our class that survives `instanceof` falling apart across build boundaries. */
export function isMoteError(value: unknown): value is MoteError {
  return (
    value instanceof MoteError ||
    (Boolean(value) &&
      typeof value === 'object' &&
      (value as { name?: unknown }).name === 'MoteError' &&
      isMoteErrorCode((value as { code?: unknown }).code))
  );
}

/** Text for a code. An unknown code must not break the throw: the message stays explainable. */
function readMessage(code: MoteErrorCode): string {
  // The cast stands in for a registry write: the key is typed, but a JS call can pass anything.
  return (ERROR_MESSAGES as Record<string, string>)[code] ?? `unknown error code (${code})`;
}

function formatMessage(code: MoteErrorCode, details: MoteErrorDetails | undefined): string {
  const text = readMessage(code);
  if (!details || Object.keys(details).length === 0) {
    return `${code}: ${text}`;
  }
  return `${code}: ${text}: ${JSON.stringify(details)}`;
}
