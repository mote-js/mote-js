import { RuleTester } from 'eslint';
import { describe, it } from 'vitest';

import { templateAttributeCaseRule } from '../src/rules/template/attribute-case.js';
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

describe('template-attribute-case — mote-js templates', () => {
  ruleTester.run('принимает kebab-case, нативные имена и foreign-атрибуты', templateAttributeCaseRule, {
    invalid: [],
    valid: [
      { code: '<div></div>', filename: 'index.html' },
      { code: '<recipe-card is-primary></recipe-card>', filename: 'index.html' },
      { code: '<input type="text" disabled>', filename: 'index.html' },
      { code: '<div data-id="1" aria-label="x"></div>', filename: 'index.html' },
      { code: '<svg viewBox="0 0 1 1"><path d="M0 0"></path></svg>', filename: 'index.html' },
      { code: '<math><mi>x</mi></math>', filename: 'index.html' },
    ],
  });

  ruleTester.run('репортит camelCase-имена и фиксит их в kebab-case', templateAttributeCaseRule, {
    invalid: [
      {
        code: '<recipe-card isPrimary></recipe-card>',
        errors: [{ messageId: 'attributeCase' }],
        filename: 'index.html',
        output: '<recipe-card is-primary></recipe-card>',
      },
      {
        code: '<recipe-card title="Борщ" isPrimary="true"></recipe-card>',
        errors: [{ messageId: 'attributeCase' }],
        filename: 'index.html',
        output: '<recipe-card title="Борщ" is-primary="true"></recipe-card>',
      },
      {
        code: '<div strokeWidth="1"></div>',
        errors: [{ messageId: 'attributeCase' }],
        filename: 'index.html',
        output: '<div stroke-width="1"></div>',
      },
      {
        code: '<div><ui-button isAnimated="true"></ui-button></div>',
        errors: [{ messageId: 'attributeCase' }],
        filename: 'index.html',
        output: '<div><ui-button is-animated="true"></ui-button></div>',
      },
    ],
    valid: [],
  });

  ruleTester.run('пропускает foreign-потомков svg без репорта', templateAttributeCaseRule, {
    invalid: [],
    valid: [
      { code: '<svg viewBox="0 0 1 1"><path strokeWidth="1"></path></svg>', filename: 'index.html' },
      { code: '<svg><foreignObject></foreignObject></svg>', filename: 'index.html' },
    ],
  });
});
