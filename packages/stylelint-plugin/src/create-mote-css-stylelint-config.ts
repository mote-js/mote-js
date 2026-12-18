import type { Config } from 'stylelint';

export type MessagesLocale = 'en' | 'ru';

export type CreateMoteCssStylelintConfigOptions = {
  blockPrefix?: string;
  ignoreFiles?: string[];
  messagesLocale?: MessagesLocale;
};

const MOTE_CSS_RULE_IDS = [
  'mote-css/block-matches-component',
  'mote-css/block-vars-cssdoc',
  'mote-css/no-block-as-element',
  'mote-css/no-block-var-declarations',
  'mote-css/no-foreign-block-selectors',
  'mote-css/no-nested-global-attribute-selectors',
  'mote-css/no-px-units',
] as const;

function moteCssRulesWithLocale(messagesLocale: MessagesLocale): NonNullable<Config['rules']> {
  const rules: NonNullable<Config['rules']> = {};
  for (const ruleId of MOTE_CSS_RULE_IDS) {
    rules[ruleId] = [true, { messagesLocale }];
  }
  return rules;
}

function selectorClassPattern(blockPrefix?: string): string {
  const escaped = (blockPrefix ?? '').replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
  const bem = '[a-z][a-z0-9]*(?:-[a-z0-9]+)*(?:__[a-z0-9]+(?:-[a-z0-9]+)*)?(?:--[a-z0-9]+(?:-[a-z0-9]+)*)?';
  return `^${escaped}${bem}$`;
}

export function createMoteCssStylelintConfig(options: CreateMoteCssStylelintConfigOptions = {}): Config {
  const messagesLocale = options.messagesLocale ?? 'en';
  const moteCssRules = moteCssRulesWithLocale(messagesLocale);

  return {
    extends: ['stylelint-config-standard', 'stylelint-config-recess-order'],
    ignoreFiles: ['build/**', 'packages/*/build/**', '**/node_modules/**', ...(options.ignoreFiles ?? [])],
    overrides: [
      {
        files: ['**/*.css'],
        plugins: ['@mote-js/stylelint-plugin'],
        rules: {
          ...moteCssRules,
          'selector-pseudo-class-no-unknown': [true, { ignorePseudoClasses: ['global', 'local'] }],
        },
      },
    ],
    plugins: ['stylelint-plugin-logical-css'],
    rules: {
      'logical-css/require-logical-properties': [true, { fix: true }],
      'selector-class-pattern': [selectorClassPattern(options.blockPrefix), { resolveNestedSelectors: true }],
    },
  };
}
