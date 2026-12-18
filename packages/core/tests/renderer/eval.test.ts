import { describe, expect, it } from 'vitest';

import { isMoteError } from '../../src/err-code/index.js';
import {
  clearExpressionCache,
  compileEvent,
  compileExpression,
  liveLoopScope,
  loopScope,
} from '../../src/renderer/eval.js';

/**
 * `{…}` как функция над областью видимости (3, 4).
 *
 * Рендерер ничего не разбирает: имена читаются с объекта, и именно поэтому `{count++}` пишет в сигнал, а не в
 * его копию. Здесь — только то, что шаблоны проверяют косвенно: форма ошибки, кэш и живые переменные цикла.
 */
describe('выражение шаблона (3)', () => {
  it('имена читаются из области, запись уходит в неё же', () => {
    const scope = { count: 1, label: 'x' };
    expect(compileExpression('count + 1')(scope)).toBe(2);
    expect(compileExpression('`${label}: ${count}`')(scope)).toBe('x: 1');
    const plus = compileExpression('count++');
    plus(scope);
    plus(scope);
    expect(scope.count).toBe(3);
  });

  it('текст, который не разбирается, — E_EXPRESSION_COMPILE, а не SyntaxError из new Function', () => {
    let err: unknown = null;
    try {
      compileExpression('1 +', 12);
    } catch (e) {
      err = e;
    }
    expect(isMoteError(err)).toBe(true);
    expect((err as { code: string }).code).toBe('E_EXPRESSION_COMPILE');
    expect((err as { details?: { at?: number; expression?: string } }).details?.expression).toBe('1 +');
  });

  it('кэш по тексту: одна строка — одна функция', () => {
    clearExpressionCache();
    const run = compileExpression('a * 2');
    expect(compileExpression('a * 2')).toBe(run);
  });

  it('$event доступен обработчику, остальное берётся из той же области (2.6)', () => {
    expect(compileEvent('$event.detail + count')({ count: 1 }, { detail: 41 })).toBe(42);
  });

  it('переменные цикла: у loopScope значение зафиксировано, у liveLoopScope — читается каждый раз (2.7)', () => {
    let item = 'a';
    let at = 0;
    const read = compileExpression('row + i');
    expect(read(loopScope({ count: 2 }, 'row', item, 'i', 1))).toBe('a1');
    item = 'b';
    const live = liveLoopScope(
      { count: 2 },
      'row',
      'i',
      () => item,
      () => at,
    );
    expect(read(live)).toBe('b0');
    at = 3;
    expect(read(live)).toBe('b3');
  });
});
