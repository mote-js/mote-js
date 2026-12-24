import { describe, expect, it } from 'vitest';

import { motePlugin } from '../plugin.js';

const PLUGIN_RULES = [
  'boolean-flag-naming',
  'forbidden-filename-patterns',
  'no-class-suffix-identifier',
  'no-default-export',
  'template-attribute-case',
  'template-boolean-shorthand',
  'void-requires-catch',
];

describe('mote plugin surface', () => {
  it('hosts the rules it implements', () => {
    expect(Object.keys(motePlugin.rules ?? {}).sort()).toEqual(PLUGIN_RULES);
  });
});
