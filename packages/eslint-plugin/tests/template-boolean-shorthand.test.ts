import { RuleTester } from 'eslint';
import { describe, it } from 'vitest';

import { templateBooleanShorthandRule } from '../src/rules/template/boolean-shorthand.js';
import { moteJsTemplateParser } from '../src/template/parser.js';

const ruleTester = new RuleTester({
  languageOptions: {
    parser: moteJsTemplateParser,
  },
});
// RuleTester откатывается на пустые обработчики, когда `describe`/`it` не глобальны; хуки vitest
// назначаются явно. `run` вызывается на уровне describe и сам создаёт suite с именем кейса —
// вложить его в `it` нельзя: suite внутри test запрещён.
RuleTester.describe = describe;

RuleTester.it = it;

describe('template-boolean-shorthand — mote-js templates', () => {
  ruleTester.run('принимает краткую форму, привязки и не-булевы имена', templateBooleanShorthandRule, {
    invalid: [],
    valid: [
      { code: '<div></div>', filename: 'index.html' },
      { code: '<input disabled>', filename: 'index.html' },
      { code: '<recipe-card is-primary></recipe-card>', filename: 'index.html' },
      { code: '<recipe-card isPrimary></recipe-card>', filename: 'index.html' },
      { code: '<input disabled="{done}">', filename: 'index.html' },
      { code: '<div aria-hidden="true"></div>', filename: 'index.html' },
      { code: '<input type="text" checked>', filename: 'index.html' },
    ],
  });

  ruleTester.run('репортит ="true" и ="" с фиксом в краткую форму', templateBooleanShorthandRule, {
    invalid: [
      {
        code: '<input type="text" checked="true">',
        errors: [{ messageId: 'booleanShorthand' }],
        filename: 'index.html',
        output: '<input type="text" checked>',
      },
      {
        code: '<recipe-card title="Паста" is-primary=""></recipe-card>',
        errors: [{ messageId: 'booleanShorthand' }],
        filename: 'index.html',
        output: '<recipe-card title="Паста" is-primary></recipe-card>',
      },
    ],
    valid: [],
  });

  ruleTester.run('репортит прочие статические значения без фикса', templateBooleanShorthandRule, {
    invalid: [
      {
        code: '<input disabled="false">',
        errors: [{ messageId: 'booleanShorthand' }],
        filename: 'index.html',
        output: null,
      },
      {
        code: '<input has-submit="1">',
        errors: [{ messageId: 'booleanShorthand' }],
        filename: 'index.html',
        output: null,
      },
    ],
    valid: [],
  });

  ruleTester.run('равноправит kebab и camel написания одного имени', templateBooleanShorthandRule, {
    invalid: [
      {
        code: '<recipe-card is-primary="true"></recipe-card>',
        errors: [{ messageId: 'booleanShorthand' }],
        filename: 'index.html',
        output: '<recipe-card is-primary></recipe-card>',
      },
      {
        code: '<recipe-card isPrimary="true"></recipe-card>',
        errors: [{ messageId: 'booleanShorthand' }],
        filename: 'index.html',
        output: '<recipe-card isPrimary></recipe-card>',
      },
    ],
    valid: [],
  });
});
