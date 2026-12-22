import { describe, expect, it } from 'vitest';

import { motePlugin } from '../src/plugin.js';

const HYGIENE_RULES = [
  'boolean-flag-naming',
  'forbidden-filename-patterns',
  'no-class-suffix-identifier',
  'void-requires-catch',
];

describe('mote plugin surface', () => {
  it('hosts the hygiene rules it implements', () => {
    expect(Object.keys(motePlugin.rules ?? {}).sort()).toEqual(HYGIENE_RULES);
  });
});
