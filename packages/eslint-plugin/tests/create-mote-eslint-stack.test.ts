import { describe, expect, it } from 'vitest';

import { createMoteEslintStack } from '../src/create-mote-eslint-stack.js';

describe('createMoteEslintStack', () => {
  it('регистрирует mote-неймспейс и не эмитит settings', () => {
    const configs = createMoteEslintStack({
      rules: { 'mote/void-requires-catch': 'error' },
    });
    const pluginBlock = configs.find((entry) => entry.plugins);
    expect(Object.keys(pluginBlock?.plugins ?? {})).toEqual(['mote']);
    expect(configs.some((entry) => entry.settings !== undefined)).toBe(false);
  });

  it('включает hygiene recommended по capability', () => {
    const configs = createMoteEslintStack({
      capabilities: { hygiene: 'recommended' },
    });
    const rulesBlock = configs.find((entry) => entry.rules?.['mote/void-requires-catch'])?.rules ?? {};
    expect(rulesBlock['mote/void-requires-catch']).toBe('error');
  });

  it('без rules не включает правила стека', () => {
    const configs = createMoteEslintStack({});
    const rulesBlock = configs.find((entry) => entry.rules)?.rules ?? {};
    expect(Object.keys(rulesBlock)).toHaveLength(0);
  });
});
