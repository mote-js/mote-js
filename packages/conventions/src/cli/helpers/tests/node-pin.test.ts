import { describe, expect, it } from 'vitest';

import { readEnginesMajor } from '../node-pin.js';

describe('readEnginesMajor', () => {
  it('takes the floor a range names', () => {
    expect(readEnginesMajor({ node: '>=24 <25' })).toBe(24);
    expect(readEnginesMajor({ node: '>=24' })).toBe(24);
    expect(readEnginesMajor({ node: '^24.15.0' })).toBe(24);
    expect(readEnginesMajor({ node: ' v24 ' })).toBe(24);
    expect(readEnginesMajor({ node: '>=22 <24 || >=26' })).toBe(22);
  });

  it('names nothing for a range it would have to guess at', () => {
    expect(readEnginesMajor({ node: 'lts/*' })).toBeNull();
  });

  it('tolerates a manifest without the field, or with it written wrong', () => {
    expect(readEnginesMajor(undefined)).toBeNull();
    expect(readEnginesMajor({})).toBeNull();
    expect(readEnginesMajor({ node: 24 })).toBeNull();
    expect(readEnginesMajor(['node 24'])).toBeNull();
  });
});
