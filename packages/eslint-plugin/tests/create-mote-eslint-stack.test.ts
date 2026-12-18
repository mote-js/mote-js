import { describe, expect, it } from 'vitest';

import { createMoteEslintStack } from '../src/create-mote-eslint-stack.js';

import type { Linter } from 'eslint';

const MODULE_ORDER_RULE = 'mote-sort/module-order';

/** The rule map of the first config layer that declares the ordering rule, empty when none does. */
function rulesOf(configs: ReturnType<typeof createMoteEslintStack>): NonNullable<Linter.Config['rules']> {
  return configs.find((entry) => entry.rules?.[MODULE_ORDER_RULE])?.rules ?? {};
}

describe('createMoteEslintStack', () => {
  it('registers both namespaces and emits no settings', () => {
    const configs = createMoteEslintStack({
      rules: { [MODULE_ORDER_RULE]: 'error' },
    });
    const pluginBlock = configs.find((entry) => entry.plugins);
    expect(Object.keys(pluginBlock?.plugins ?? {}).sort()).toEqual(['mote', 'mote-sort']);
    expect(configs.some((entry) => entry.settings !== undefined)).toBe(false);
  });

  it('авто-off perfectionist при активном module-order', () => {
    const configs = createMoteEslintStack({
      rules: {
        [MODULE_ORDER_RULE]: 'error',
      },
    });
    const rulesBlock = rulesOf(configs);
    expect(rulesBlock['perfectionist/sort-modules']).toBe('off');
    expect(rulesBlock['perfectionist/sort-variable-declarations']).toBe('off');
    expect(rulesBlock['perfectionist/sort-exports']).toBe('off');
  });

  it('кладёт значения стека в опции правила, а не в settings', () => {
    const configs = createMoteEslintStack({
      messagesLocale: 'ru',
      rules: { [MODULE_ORDER_RULE]: 'error' },
      values: { moduleRanks: 'upper-camel-export' },
    });
    expect(rulesOf(configs)[MODULE_ORDER_RULE]).toEqual([
      'error',
      {
        isExecutableAfterFunctions: true,
        isFactoryRankedBeforeDerivedCamelCase: true,
        messagesLocale: 'ru',
        moduleRanks: 'upper-camel-export',
      },
    ]);
  });

  it('без rules не включает правила стека', () => {
    const configs = createMoteEslintStack({});
    const rulesBlock = configs.find((entry) => entry.rules && MODULE_ORDER_RULE in entry.rules)?.rules ?? {};
    expect(rulesBlock[MODULE_ORDER_RULE]).toBeUndefined();
  });

  it('включает hygiene recommended по capability', () => {
    const configs = createMoteEslintStack({
      capabilities: { hygiene: 'recommended' },
    });
    const rulesBlock = configs.find((entry) => entry.rules?.['mote/void-requires-catch'])?.rules ?? {};
    expect(rulesBlock['mote/void-requires-catch']).toBe('error');
  });
});
