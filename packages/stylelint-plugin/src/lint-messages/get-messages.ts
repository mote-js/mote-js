import { type StylelintMessages, stylelintMessagesEn } from './en.js';
import { stylelintMessagesRu } from './ru.js';

export type MessagesLocale = 'en' | 'ru';

function getMessages(locale: MessagesLocale): StylelintMessages {
  return locale === 'ru' ? stylelintMessagesRu : stylelintMessagesEn;
}

export { getMessages };
