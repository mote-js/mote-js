export {
  type CreateMoteEslintStackOptions,
  createMoteEslintStack,
} from './create-mote-eslint-stack.js';
export { motePlugin } from './plugin.js';
export { BOOLEAN_SORT_ATTRIBUTE_PATTERN } from './rules/hygiene/boolean-flag-patterns.js';
export { moteJsTemplateParser } from './template/parser.js';

export type {
  MoteJsAttribute,
  MoteJsChild,
  MoteJsElement,
  MoteJsLoc,
  MoteJsPosition,
  MoteJsProgram,
  MoteJsText,
} from './template/parser.js';
