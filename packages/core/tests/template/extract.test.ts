import { describe, expect, it } from 'vitest';

import {
  extractInterpolations,
  hasInterpolation,
  parseSignalPath,
  readSingleExpression,
  unescapeBraces,
} from '../../src/template/extract.js';

const scan = (raw: string, offset = 0) => extractInterpolations(raw, offset);

describe('extractInterpolations', () => {
  it('обычный текст — один литерал', () => {
    const { errors, parts } = scan('hello');
    expect(errors).toEqual([]);
    expect(parts).toHaveLength(1);
    expect(parts[0]).toMatchObject({ end: 5, kind: 'literal', start: 0, text: 'hello' });
  });

  it('смещения абсолютны, если передан offset', () => {
    const { parts } = scan('a{x}', 100);
    expect(parts.map((p) => [p.kind, p.start, p.end])).toEqual([
      ['literal', 100, 101],
      ['expression', 101, 104],
    ]);
  });

  it('граница выражения — { и парная }', () => {
    const expr = scan('{user.name}').parts[0];
    expect(expr).toMatchObject({ kind: 'expression', text: 'user.name' });
  });

  it('вложенные скобки не закрывают выражение', () => {
    const { parts } = scan('{ obj:{a:1}.a }');
    expect(parts).toHaveLength(1);
    expect(parts[0]?.text).toBe('obj:{a:1}.a');
  });

  it('строка и шаблон прячут своё содержимое', () => {
    expect(scan("{'}'}").errors).toEqual([]);
    expect(scan("{'}'}").parts[0]?.text).toBe("'}'");
    const nested = scan('{`${inner}`}').parts;
    expect(nested).toHaveLength(1);
    expect(nested[0]?.text).toBe('`${inner}`');
  });

  it('комментарии внутри выражения не считаются', () => {
    expect(scan('{a /* } */ + b}').parts[0]?.text).toBe('a /* } */ + b');
    expect(scan('{a} // }').parts[0]?.text).toBe('a');
  });

  it('деление не читается как регулярка, а регулярка — как конец', () => {
    expect(scan('{a / b}').parts[0]?.text).toBe('a / b');
    expect(scan("{'x'.replace(/}/g, '')}").errors).toEqual([]);
  });

  it('текст обрезается, contentStart остаётся на месте', () => {
    const expr = scan('{   x + 1   }').parts[0];
    expect(expr?.text).toBe('x + 1');
    expect(expr?.contentStart).toBe(4);
    expect(expr?.contentEnd).toBe(9);
  });

  it('незакрытое { помечается, остаток сохраняется текстом', () => {
    const { errors, parts } = scan('{oops tail');
    expect(errors).toHaveLength(1);
    expect(errors[0]?.detail).toContain('never closed');
    expect(parts.some((p) => p.kind === 'literal' && p.text.includes('tail'))).toBe(true);
  });

  it('одиночная } — просто текст', () => {
    const { errors, parts } = scan('a}b');
    expect(errors).toEqual([]);
    expect(parts).toHaveLength(1);
    expect(parts[0]?.text).toBe('a}b');
  });

  it('несколько выражений идут по порядку', () => {
    expect(scan('{a} и {b}').parts.map((p) => p.kind)).toEqual(['expression', 'literal', 'expression']);
  });

  it('экранированная скобка остаётся текстом', () => {
    const { errors, parts } = scan('a \\{b} c');
    expect(errors).toEqual([]);
    expect(parts).toHaveLength(1);
    expect(parts[0]?.text).toBe('a \\{b} c');
    expect(unescapeBraces(parts[0]?.text ?? '')).toBe('a {b} c');
  });

  it('после экранирования следующее выражение находится', () => {
    const { parts } = scan('\\{x} и {y}');
    expect(parts.map((p) => [p.kind, p.text])).toEqual([
      ['literal', '\\{x} и '],
      ['expression', 'y'],
    ]);
  });
});

describe('помощники', () => {
  it('readSingleExpression узнаёт ровно одно выражение', () => {
    const one = scan('{x}').parts;
    expect(readSingleExpression(one)?.text).toBe('x');
    expect(readSingleExpression(scan('a{x}').parts)).toBeNull();
    expect(readSingleExpression(scan('{a}{b}').parts)).toBeNull();
    expect(readSingleExpression(scan('текст').parts)).toBeNull();
  });

  it('parseSignalPath принимает только путь', () => {
    expect(parseSignalPath('email')).toEqual(['email']);
    expect(parseSignalPath('user.email')).toEqual(['user', 'email']);
    expect(parseSignalPath('a . b')).toEqual(['a', 'b']);
    expect(parseSignalPath('a + b')).toBeNull();
    expect(parseSignalPath('a?.b')).toBeNull();
    expect(parseSignalPath('1a')).toBeNull();
    expect(parseSignalPath('')).toBeNull();
  });

  it('unescapeBraces снимает обратную косую черту только перед скобкой', () => {
    expect(unescapeBraces('a \\{ b \\} c')).toBe('a { b } c');
    expect(unescapeBraces('C:\\path')).toBe('C:\\path');
    expect(unescapeBraces('без косых')).toBe('без косых');
  });

  it('hasInterpolation — дешёвая проверка перед сканированием', () => {
    expect(hasInterpolation('x {y}')).toBe(true);
    expect(hasInterpolation('x }y')).toBe(false);
    expect(hasInterpolation('x \\{y}')).toBe(false);
    expect(hasInterpolation('текст')).toBe(false);
  });
});
