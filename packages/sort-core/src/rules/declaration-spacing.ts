import { checkBlankLines } from '../internal/script-order-core.js';
import { getMessages } from '../lint-messages/get-messages.js';

import type { Rule } from 'eslint';
import type { Node } from 'estree';

type ProgramBodyNode = Node & { parent?: Node | null };

const declarationSpacingRule: Rule.RuleModule = {
  create(context) {
    return {
      Program(node: ProgramBodyNode & { body?: Node[] }) {
        if (node.parent) {
          return;
        }
        const body = node.body ?? [];
        // `fixable: 'whitespace'` above is a promise: the blank lines this rule asks for are inserted,
        // and the one under a JSDoc is removed.
        checkBlankLines(body as unknown as Parameters<typeof checkBlankLines>[0], context, true);
      },
    };
  },
  meta: {
    docs: {
      description: 'Blank lines after imports, multiline declarations, and ladder rungs.',
    },
    fixable: 'whitespace',
    messages: { ...getMessages('en').spacingMeta },
    schema: [
      {
        additionalProperties: false,
        properties: {
          messagesLocale: { enum: ['en', 'ru'] },
        },
        type: 'object',
      },
    ],
    type: 'layout',
  },
};

export { declarationSpacingRule };
