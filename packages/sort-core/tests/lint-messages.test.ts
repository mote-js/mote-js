import { describe, expect, it } from 'vitest';

import { getMessages } from '../src/lint-messages/get-messages.js';

describe('lint messages', () => {
  it('ru locale formats partOrder', () => {
    const { format } = getMessages('ru');
    const text = format('partOrder', {
      name: 'foo',
      part: 'constants',
      prevName: 'bar',
      prevPart: 'types',
    });
    expect(text).toContain('foo');
    expect(text).toContain('bar');
  });
});
