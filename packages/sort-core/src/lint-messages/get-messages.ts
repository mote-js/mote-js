import { spacingMeta as enSpacingMeta, formatEn } from './en.js';
import { formatRu, spacingMeta as ruSpacingMeta } from './ru.js';

import type { Rule } from 'eslint';
import type { MessagesLocale } from '../internal/script-order-types.js';

type MessageBundle = {
  format: (key: keyof typeof enSpacingMeta, data: Record<string, string>) => string;
  spacingMeta: typeof enSpacingMeta | typeof ruSpacingMeta;
};

function getMessages(locale: MessagesLocale): MessageBundle {
  const format = locale === 'ru' ? formatRu : formatEn;
  return {
    format,
    spacingMeta: locale === 'ru' ? ruSpacingMeta : enSpacingMeta,
  };
}

/**
 * Report language of one rule run. The locale is a rule option and nothing else:
 * `settings` belongs to the hosting stack, not to the engine, so a value placed
 * there would be an invisible second channel into the same rule.
 */
function resolveLocale(context: Rule.RuleContext): MessagesLocale {
  const [options] = context.options as readonly unknown[];
  const fromOptions =
    typeof options === 'object' && options !== null
      ? (options as { messagesLocale?: MessagesLocale }).messagesLocale
      : undefined;
  const locale = fromOptions ?? 'en';
  return locale === 'ru' ? 'ru' : 'en';
}

export { getMessages, resolveLocale };
