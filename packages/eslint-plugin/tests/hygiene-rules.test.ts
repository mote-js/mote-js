import { RuleTester } from 'eslint';
import { describe, it } from 'vitest';

import { motePlugin } from '../src/plugin.js';

const ruleTester = new RuleTester({
  languageOptions: {
    ecmaVersion: 'latest',
  },
  plugins: {
    mote: motePlugin,
  },
});

describe('mote hygiene rules', () => {
  it('void-requires-catch', () => {
    ruleTester.run('void-requires-catch', motePlugin.rules?.['void-requires-catch'] as never, {
      invalid: [
        {
          code: 'void initialize();',
          errors: [{ messageId: 'requiresCatch' }],
        },
      ],
      valid: [{ code: 'void loadApp().catch(reportError);' }],
    });
  });
});
