import { templateAttributeCaseRule } from './attribute-case.js';
import { templateBooleanShorthandRule } from './boolean-shorthand.js';

/** Плагин template-правил: правила над AST mote-js template-парсера */
const templateRulesPlugin = {
  rules: {
    'template-attribute-case': templateAttributeCaseRule,
    'template-boolean-shorthand': templateBooleanShorthandRule,
  },
};

export { templateRulesPlugin };
