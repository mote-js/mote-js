import { describe, expect, it } from 'vitest';

import { stylelintMessagesEn } from '../../../dist/lint-messages/en.js';
import { getMessages } from '../../../dist/lint-messages/get-messages.js';
import { stylelintMessagesRu } from '../../../dist/lint-messages/ru.js';

describe('stylelint lint-messages', () => {
  it('en и ru имеют одинаковый набор ключей', () => {
    const enKeys = Object.keys(stylelintMessagesEn).sort();
    const ruKeys = Object.keys(stylelintMessagesRu).sort();
    expect(ruKeys).toEqual(enKeys);
  });

  it('ru locale возвращает русский текст for forbiddenDeclaration', () => {
    const messages = getMessages('ru');
    const text = messages.forbiddenDeclaration('--dialog-gap');
    expect(text).toContain('Неожиданное объявление');
    expect(text).toContain('--dialog-gap');
  });
});
