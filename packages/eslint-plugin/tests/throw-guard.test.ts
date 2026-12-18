import { describe, expect, it } from 'vitest';

import { createMoteEslintStack } from '../src/create-mote-eslint-stack.js';

const MODULE_ORDER_RULE = 'mote-sort/module-order';

describe('isThrowGuardLazyConstEnabled', () => {
  it('пробрасывает флаг в опции правила, которые включил стек', () => {
    const configs = createMoteEslintStack({
      rules: { [MODULE_ORDER_RULE]: 'error' },
      values: { isThrowGuardLazyConstEnabled: true },
    });
    const rulesBlock = configs.find((entry) => entry.rules?.[MODULE_ORDER_RULE])?.rules ?? {};
    expect(rulesBlock[MODULE_ORDER_RULE]).toEqual([
      'error',
      expect.objectContaining({ isThrowGuardLazyConstEnabled: true }),
    ]);
  });

  it('не оставляет ключ в опциях, когда флаг не выбран', () => {
    const configs = createMoteEslintStack({
      rules: { [MODULE_ORDER_RULE]: 'error' },
    });
    const rulesBlock = configs.find((entry) => entry.rules?.[MODULE_ORDER_RULE])?.rules ?? {};
    const [, options] = rulesBlock[MODULE_ORDER_RULE] as [unknown, Record<string, unknown>];
    expect(options).not.toHaveProperty('isThrowGuardLazyConstEnabled');
  });
});
