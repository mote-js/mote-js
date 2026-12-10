// The package root entry: the whole public API. Modules live as folders under `src/` and are not
// reachable on their own — a consumer sees this file (and the future `exports` subpaths).
export {
  batch,
  computed,
  createScope,
  effect,
  onCleanup,
  signal,
  untrack,
} from './signals/index.js';
export type {
  Cleanup,
  Computed,
  Disposable,
  Effect,
  Scope,
  Signal,
} from './signals/index.js';

// Errors: branch on `err.code`; the class exists for `instanceof` and for your own throws.
export { ERROR_MESSAGES, isMoteError, isMoteErrorCode, MoteError } from './err-code/index.js';
export type { MoteErrorCode, MoteErrorDetails } from './err-code/index.js';
