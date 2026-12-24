import { isRecord } from './record.js';

/**
 * Reads the Node major a manifest declares in `engines.node`. The first number a range names is the floor the
 * repository is tested on (`>=24 <25` and `>=24` both say 24), which is what `.nvmrc` has to match; a range
 * written some other way (`lts/*`) is reported as naming nothing rather than guessed at.
 * @param engines Value of the `engines` field of a manifest.
 * @returns The major version, `null` when the field is absent or does not name one.
 */
function readEnginesMajor(engines: unknown): null | number {
  const field = isRecord(engines) ? engines.node : undefined;

  if (typeof field !== 'string') {
    return null;
  }

  const matched = /^\s*(?:>=|\^|~|v)?\s*(\d+)/u.exec(field);
  return matched?.[1] === undefined ? null : Number.parseInt(matched[1], 10);
}

export { readEnginesMajor };
