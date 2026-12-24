import { describe, expect, it } from 'vitest';

import { createMoteEslintStack } from '../create-mote-eslint-stack.js';
import { moteJsTemplateParser } from '../template/parser.js';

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

  it('дефолт hygiene задаёт строгий шаблон имён тестов', () => {
    const configs = createMoteEslintStack({
      capabilities: { hygiene: 'recommended' },
    });
    const rulesBlock = configs.find((entry) => entry.rules?.['mote/forbidden-filename-patterns'])?.rules ?? {};

    expect(rulesBlock['mote/forbidden-filename-patterns']).toEqual([
      'error',
      {
        allow: ['**/tests/*.test.ts'],
        forbid: ['**/*.spec.ts', '**/*.test.ts'],
        requiresModulePair: true,
      },
    ]);
  });

  it('без rules не включает правила стека', () => {
    const configs = createMoteEslintStack({});
    const rulesBlock = configs.find((entry) => entry.rules)?.rules ?? {};
    expect(Object.keys(rulesBlock)).toHaveLength(0);
  });

  it('включает template-блок по capability hasTemplateAttributeRules', () => {
    const off = createMoteEslintStack({ capabilities: { hygiene: 'recommended' } });
    expect(off.some((entry) => entry.rules?.['mote/template-boolean-shorthand'] !== undefined)).toBe(false);

    const on = createMoteEslintStack({
      capabilities: { hasTemplateAttributeRules: true },
      templateFiles: 'src/**/*.html',
    });
    const templateBlock = on.find((entry) => entry.rules?.['mote/template-boolean-shorthand'] !== undefined);
    expect(templateBlock?.files).toEqual(['src/**/*.html']);
    expect(templateBlock?.rules?.['mote/template-attribute-case']).toBe('error');
    expect(templateBlock?.rules?.['mote/template-boolean-shorthand']).toBe('error');
    expect(templateBlock?.languageOptions?.parser).toBe(moteJsTemplateParser);

    const defaulted = createMoteEslintStack({ capabilities: { hasTemplateAttributeRules: true } });
    const defaultedBlock = defaulted.find((entry) => entry.rules?.['mote/template-boolean-shorthand'] !== undefined);
    expect(defaultedBlock?.files).toEqual(['**/*.html']);
  });
});
