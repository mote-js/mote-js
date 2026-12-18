import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { motePlugin } from '../src/plugin.js';
import { ESLINT_PLUGIN_NAME, ESLINT_PLUGIN_VERSION } from '../src/version.js';

const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
  name: string;
  version: string;
};

describe('package identity', () => {
  it('states the name and version the manifest carries', () => {
    expect(ESLINT_PLUGIN_NAME).toBe(manifest.name);
    expect(ESLINT_PLUGIN_VERSION).toBe(manifest.version);
    expect(motePlugin.meta).toEqual({ name: ESLINT_PLUGIN_NAME, version: ESLINT_PLUGIN_VERSION });
  });
});
