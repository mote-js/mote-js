import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { moteSortPlugin } from '../src/index.js';
import { SORT_CORE_NAME, SORT_CORE_VERSION } from '../src/version.js';

const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
  name: string;
  version: string;
};

describe('package identity', () => {
  it('states the name and version the manifest carries', () => {
    expect(SORT_CORE_NAME).toBe(manifest.name);
    expect(SORT_CORE_VERSION).toBe(manifest.version);
    expect(moteSortPlugin.meta).toEqual({ name: SORT_CORE_NAME, version: SORT_CORE_VERSION });
  });
});
