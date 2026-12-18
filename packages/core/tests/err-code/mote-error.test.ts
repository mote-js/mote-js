import { describe, expect, it } from 'vitest';

import { ERROR_MESSAGES, isMoteError, isMoteErrorCode, MoteError } from '../../src/err-code/index.js';

import type { MoteErrorCode } from '../../src/err-code/index.js';

describe('MoteError', () => {
  it('несёт код и читается по нему', () => {
    const err = new MoteError('E_CYCLE_DETECTED');
    expect(err).toBeInstanceOf(Error);
    expect(err.code).toBe('E_CYCLE_DETECTED');
    expect(err.name).toBe('MoteError');
    expect(err.message.startsWith('E_CYCLE_DETECTED:')).toBe(true);
  });

  it('добавляет данные в сообщение, не меняя кода', () => {
    const err = new MoteError('E_EFFECT_LOOP', { passes: 1001 });
    expect(err.code).toBe('E_EFFECT_LOOP');
    expect(err.details).toEqual({ passes: 1001 });
    expect(err.message).toContain('1001');
  });

  it('переносит причину через стандартный cause', () => {
    const cause = new Error('inner');
    const err = new MoteError('E_INTERNAL', undefined, { cause });
    expect(err.cause).toBe(cause);
    expect(err.details).toBeUndefined();
  });

  it('каждому коду реестра соответствует сообщение', () => {
    for (const code of Object.keys(ERROR_MESSAGES)) {
      expect(isMoteErrorCode(code)).toBe(true);
      expect(new MoteError(code as MoteErrorCode).message).toContain(code);
    }
  });

  it('тексты реестра — на английском: пакет публичный', () => {
    for (const text of Object.values(ERROR_MESSAGES)) {
      expect(text).toMatch(/^[\x20-\x7E]+$/);
    }
  });

  it('неизвестный код из JS не ломает бросок', () => {
    const err = new MoteError('E_NOT_IN_REGISTRY' as MoteErrorCode);
    expect(err.message).toContain('unknown error code');
    // Экземпляр проходит по классу; подделка с тем же именем и чужим кодом — нет.
    expect(isMoteError(err)).toBe(true);
    expect(isMoteError({ code: 'E_NOT_IN_REGISTRY', name: 'MoteError' })).toBe(false);
  });
});
