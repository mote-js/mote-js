import type { MessagesLocale } from './get-messages.js';

export function resolveMessagesLocale(secondary: unknown): MessagesLocale {
  if (typeof secondary === 'object' && secondary !== null && 'messagesLocale' in secondary) {
    const candidate = (secondary as { messagesLocale?: unknown }).messagesLocale;
    return candidate === 'ru' ? 'ru' : 'en';
  }
  return 'en';
}
