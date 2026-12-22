import { describe, expect, it } from 'vitest';

import { createRecommendedEslintStack } from '../src/eslint/recommended-stack.js';

const DECLARATION_SPACING_RULE = 'code-sort/declaration-spacing';
const MODULE_ORDER_RULE = 'code-sort/module-order';

function findRulesBlock(configs: ReturnType<typeof createRecommendedEslintStack>, ruleId: string) {
  // В flat config побеждает последний блок: правило встречается и в hygiene-слое (сырая severity),
  // и в слое порядка (полные опции) — смотрим на последний.
  const blocks = configs.filter((entry) => entry.rules?.[ruleId] !== undefined);
  return blocks.at(-1)?.rules ?? {};
}

describe('createRecommendedEslintStack — ordering layer', () => {
  it('регистрирует code-sort-плагин сортировщика', () => {
    const configs = createRecommendedEslintStack();
    expect(configs.some((entry) => entry.plugins?.['code-sort'] !== undefined)).toBe(true);
  });

  it('мержит values и locale в опции code-sort/module-order', () => {
    const configs = createRecommendedEslintStack({
      messagesLocale: 'ru',
      rules: { [MODULE_ORDER_RULE]: 'error' },
      values: { moduleRanks: 'upper-camel-export' },
    });
    expect(findRulesBlock(configs, MODULE_ORDER_RULE)[MODULE_ORDER_RULE]).toEqual([
      'error',
      {
        isExecutableAfterFunctions: true,
        isFactoryRankedBeforeDerivedCamelCase: true,
        messagesLocale: 'ru',
        moduleRanks: 'upper-camel-export',
      },
    ]);
  });

  it('передаёт locale в code-sort/declaration-spacing', () => {
    const configs = createRecommendedEslintStack({
      messagesLocale: 'ru',
      rules: { [DECLARATION_SPACING_RULE]: 'error' },
    });
    expect(findRulesBlock(configs, DECLARATION_SPACING_RULE)[DECLARATION_SPACING_RULE]).toEqual([
      'error',
      { messagesLocale: 'ru' },
    ]);
  });

  it('выключает perfectionist-конфликты, когда module-order включён', () => {
    const configs = createRecommendedEslintStack({
      rules: { [MODULE_ORDER_RULE]: 'error' },
    });
    const rulesBlock = findRulesBlock(configs, MODULE_ORDER_RULE);
    expect(rulesBlock['perfectionist/sort-modules']).toBe('off');
    expect(rulesBlock['perfectionist/sort-variable-declarations']).toBe('off');
    expect(rulesBlock['perfectionist/sort-exports']).toBe('off');
  });

  it('не трогает опции выключенного правила', () => {
    const configs = createRecommendedEslintStack({
      rules: { [MODULE_ORDER_RULE]: 'off' },
    });
    expect(findRulesBlock(configs, MODULE_ORDER_RULE)[MODULE_ORDER_RULE]).toBe('off');
  });

  it('пробрасывает isThrowGuardLazyConstEnabled в опции правила, которое включил стек', () => {
    const configs = createRecommendedEslintStack({
      rules: { [MODULE_ORDER_RULE]: 'error' },
      values: { isThrowGuardLazyConstEnabled: true },
    });
    expect(findRulesBlock(configs, MODULE_ORDER_RULE)[MODULE_ORDER_RULE]).toEqual([
      'error',
      expect.objectContaining({ isThrowGuardLazyConstEnabled: true }),
    ]);
  });

  it('не оставляет ключ isThrowGuardLazyConstEnabled в опциях, когда флаг не выбран', () => {
    const configs = createRecommendedEslintStack({
      rules: { [MODULE_ORDER_RULE]: 'error' },
    });
    const [, options] = findRulesBlock(configs, MODULE_ORDER_RULE)[MODULE_ORDER_RULE] as [
      unknown,
      Record<string, unknown>,
    ];
    expect(options).not.toHaveProperty('isThrowGuardLazyConstEnabled');
  });
});

describe('createRecommendedEslintStack — template layer', () => {
  it('включает template-правила регистра и булева краткого формы с template-парсером на **/*.html', () => {
    const configs = createRecommendedEslintStack();
    const templateBlock = configs.find((entry) => entry.rules?.['mote/template-boolean-shorthand'] !== undefined);
    expect(templateBlock?.rules?.['mote/template-attribute-case']).toBe('error');
    expect(templateBlock?.rules?.['mote/template-boolean-shorthand']).toBe('error');
    expect(templateBlock?.files).toContain('**/*.html');
    expect(templateBlock?.languageOptions?.parser).toBeDefined();
  });

  it('хост выключает template-слой явным флагом', () => {
    const configs = createRecommendedEslintStack({
      capabilities: { hasTemplateAttributeRules: false },
    });
    expect(configs.some((entry) => entry.rules?.['mote/template-boolean-shorthand'] !== undefined)).toBe(false);
  });

  it('сохраняет template- и hygiene-дефолты при host-перекрытии capabilities', () => {
    const configs = createRecommendedEslintStack({
      capabilities: { hygiene: 'recommended' },
    });
    expect(configs.some((entry) => entry.rules?.['mote/template-boolean-shorthand'] !== undefined)).toBe(true);
    expect(configs.some((entry) => entry.rules?.['mote/void-requires-catch'] !== undefined)).toBe(true);
  });
});
