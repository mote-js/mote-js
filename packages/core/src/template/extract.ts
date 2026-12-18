/**
 * `{}` extraction: the boundary between HTML text and JS source.
 *
 * A template author writes JS inside `{}`, and the compiler needs to know exactly where that JS begins
 * and ends — both to type-check it (step 3) and to emit it into a render function (step 4). Cutting on
 * the closing brace is not enough: `{ {a: 1}.a }` has an inner brace, `{'}'}` has a brace inside a
 * string, and a template literal inside an interpolation nests its own `${}`. So the scanner below
 * tracks bracket depth together with string, template and comment state.
 *
 * A brace that is meant as text is escaped: `\{` and `\}` stay in the literal part and {@link
 * unescapeBraces} removes the backslash when the text is written out. A `}` with no opening `{` needs
 * no escape — only an opening brace starts an expression.
 *
 * Offsets are absolute positions in the template source, which is what makes a diagnostic land on the
 * right characters in the `.html` file.
 */
type ExpressionScan = {
  /** Index of the `}` that closes the interpolation. */
  end: number;
};

/** One piece of an interpolated value: text as written, or a JS expression. */
export type Interpolation = {
  readonly contentEnd?: number;
  /** Expression only: the JS source span, i.e. without the `{` and `}` delimiters. */
  readonly contentStart?: number;
  /** End past the last character of the piece. */
  readonly end: number;
  readonly kind: 'expression' | 'literal';
  /** Start of the whole piece: `{` for an expression, the first character for a literal. */
  readonly start: number;
  /**
   * For a literal, the text as written, escapes included — see {@link unescapeBraces}. For an
   * expression, the JS source between `{` and the matching `}` — trimmed of the padding whitespace,
   * with {@link contentStart} pointing at it.
   */
  readonly text: string;
};

/** A place where `{` was opened but never closed, or closed by something else than `}`. */
export type InterpolationIssue = {
  /** What the scanner saw instead, for the message. */
  readonly detail: string;
  readonly end: number;
  readonly start: number;
};

export type InterpolationResult = {
  readonly errors: readonly InterpolationIssue[];
  readonly parts: readonly Interpolation[];
};

/**
 * The last thing the scanner consumed, as far as a following `/` cares. A word is a value, so `/` after
 * it divides; an opening bracket, an operator and the start of the body all expect a value, so `/` there
 * opens a regex — which is what `{(/}/).test(s)}` needs.
 */
type PrevToken = 'expects-value' | 'value';

/** What closes a nesting the depth count follows; only `}` may end an interpolation (2.2). */
const CLOSERS = new Set([')', ']', '}']);

/** What opens a nesting the depth count follows (2.2). */
const OPENERS = new Set(['(', '[', '{']);

function blockCommentEnd(source: string, start: number): number {
  const close = source.indexOf('*/', start + 2);
  return close < 0 ? source.length : close + 2;
}

/**
 * Split a raw template fragment into literals and `{}` expressions.
 *
 * @param raw the text to scan, as written in the source
 * @param offset absolute position of `raw[0]` in the template, so reported offsets are usable there
 */
export function extractInterpolations(raw: string, offset: number): InterpolationResult {
  const parts: Interpolation[] = [];
  const errors: InterpolationIssue[] = [];
  let literalStart = 0;

  const flushLiteral = (upto: number): void => {
    if (upto <= literalStart) {
      return;
    }
    parts.push({
      end: offset + upto,
      kind: 'literal',
      start: offset + literalStart,
      text: raw.slice(literalStart, upto),
    });
  };

  let i = 0;
  while (i < raw.length) {
    if (raw[i] === '\\' && (raw[i + 1] === '{' || raw[i + 1] === '}')) {
      // An escaped brace stays text; the literal keeps both characters and the renderer drops one.
      i += 2;
      continue;
    }
    if (raw[i] === '{') {
      const closed = scanExpression(raw, i + 1);
      if (!closed) {
        errors.push({
          detail: 'the { opened here is never closed by a matching }',
          end: offset + Math.min(raw.length, i + 1 + 60),
          start: offset + i,
        });
        // Keep the remainder as literal text: one broken interpolation must not swallow the file.
        flushLiteral(raw.length);
        return { errors, parts };
      }
      flushLiteral(i);
      const contentStart = i + 1;
      const contentEnd = closed.end;
      const inner = raw.slice(contentStart, contentEnd);
      const trimmed = inner.trim();
      const lead = inner.indexOf(trimmed);
      parts.push({
        contentEnd: offset + contentStart + (lead < 0 ? 0 : lead) + trimmed.length,
        contentStart: offset + contentStart + (lead < 0 ? 0 : lead),
        end: offset + contentEnd + 1,
        kind: 'expression',
        start: offset + i,
        text: trimmed,
      });
      i = contentEnd + 1;
      literalStart = i;
      continue;
    }
    i += 1;
  }
  flushLiteral(raw.length);
  return { errors, parts };
}

/** Cheap pre-check: does this text contain a `{` that is not escaped. */
export function hasInterpolation(raw: string): boolean {
  for (let i = raw.indexOf('{'); i >= 0; i = raw.indexOf('{', i + 1)) {
    if (i === 0 || raw[i - 1] !== '\\') {
      return true;
    }
  }
  return false;
}

function lineCommentEnd(source: string, start: number): number {
  const nl = source.indexOf('\n', start);
  return nl < 0 ? source.length : nl;
}

/**
 * Split `identifier(.identifier)*` — the shape of a signal path.
 *
 * 2.3 makes `value="{email}"` a two-way binding while `value="{email + '@'}"` is one-way, and 2.6
 * resolves an event attribute written as a bare name the same way. The check is textual on purpose:
 * it must not depend on the type checker.
 */
export function parseSignalPath(text: string): null | readonly string[] {
  if (!/^[A-Za-z_$][\w$]*(\s*\.\s*[A-Za-z_$][\w$]*)*$/.test(text)) {
    return null;
  }
  return text.split('.').map((part) => part.trim());
}

/**
 * Is the value exactly one `{}` with nothing around it — the "expression attribute" case of 2.2.
 */
export function readSingleExpression(parts: readonly Interpolation[]): Interpolation | null {
  if (parts.length !== 1) {
    return null;
  }
  const only = parts[0];
  return only && only.kind === 'expression' ? only : null;
}

/**
 * Find the `}` closing an interpolation whose body starts at `start`.
 *
 * Depth counts `{}`, `[]`, `()` so an object literal inside the expression does not end it. Strings
 * and template literals hide their contents: `{'a}b'}` is one expression, and a template literal
 * re-enters interpolation tracking because of its own `${}`. Comments are skipped for the same reason.
 */
function scanExpression(source: string, start: number): ExpressionScan | null {
  let depth = 1;
  let i = start;
  let prev: PrevToken = 'expects-value';

  while (i < source.length) {
    const c = source[i] as string;

    const hidden = skipHiddenRun(source, i, prev);
    if (hidden) {
      ({ at: i, prev } = hidden);
      continue;
    }
    if (OPENERS.has(c)) {
      depth += 1;
      prev = 'expects-value';
      i += 1;
      continue;
    }
    if (CLOSERS.has(c)) {
      depth -= 1;
      if (depth === 0) {
        return c === '}' ? { end: i } : null;
      }
      if (depth < 0) {
        return null;
      }
      // A closed brace still expects a value (`{}` after a block), a paren or a bracket ends one.
      prev = c === '}' ? 'expects-value' : 'value';
      i += 1;
      continue;
    }
    if (!/\s/.test(c)) {
      prev = /[\w$]/.test(c) ? 'value' : 'expects-value';
    }
    i += 1;
  }
  return null;
}

/**
 * The run of characters that hide their contents from the depth count: a comment, a quoted string, a
 * template literal, or a regex literal (2.2).
 *
 * `null` when the character at `at` opens none of them, which is the caller's signal to read it itself.
 * A `/` is a regex only where a value is expected — the usual heuristic, and enough for template expressions;
 * a comment leaves `prev` as it was, because it says nothing about what came before it.
 */
function skipHiddenRun(source: string, at: number, prev: PrevToken): null | { at: number; prev: PrevToken } {
  const c = source[at];
  if (c === '/' && source[at + 1] === '/') {
    return { at: lineCommentEnd(source, at), prev };
  }
  if (c === '/' && source[at + 1] === '*') {
    return { at: blockCommentEnd(source, at), prev };
  }
  if (c === "'" || c === '"') {
    return { at: skipQuoted(source, at), prev: 'value' };
  }
  if (c === '`') {
    return { at: skipTemplate(source, at), prev: 'value' };
  }
  if (c === '/' && prev !== 'value') {
    return { at: skipRegex(source, at), prev: 'value' };
  }
  return null;
}

/** Skip `'...'` / `"..."`; an unterminated quote returns the end of input, so the scan stops. */
function skipQuoted(source: string, start: number): number {
  const quote = source[start];
  let i = start + 1;
  while (i < source.length) {
    if (source[i] === '\\') {
      i += 2;
      continue;
    }
    if (source[i] === quote) {
      return i + 1;
    }
    if (source[i] === '\n') {
      return i + 1;
    }
    i += 1;
  }
  return i;
}

function skipRegex(source: string, start: number): number {
  let i = start + 1;
  let isBracketed = false;
  while (i < source.length) {
    const c = source[i];
    if (c === '\\') {
      i += 2;
      continue;
    }
    if (c === '[') {
      isBracketed = true;
    } else if (c === ']') {
      isBracketed = false;
    } else if (c === '/' && !isBracketed) {
      return i + 1;
    } else if (c === '\n') {
      return i;
    }
    i += 1;
  }
  return i;
}

/**
 * Skip a template literal, including the `${}` holes inside it: a `}` in a hole closes the hole, not
 * the interpolation that contains the literal.
 */
function skipTemplate(source: string, start: number): number {
  let i = start + 1;
  while (i < source.length) {
    const c = source[i];
    if (c === '\\') {
      i += 2;
      continue;
    }
    if (c === '`') {
      return i + 1;
    }
    if (c === '$' && source[i + 1] === '{') {
      const closed = scanExpression(source, i + 2);
      i = closed ? closed.end + 1 : source.length;
      continue;
    }
    i += 1;
  }
  return i;
}

/**
 * The text a literal part renders to: escapes removed, everything else as written.
 *
 * Literal parts keep the source bytes so their offsets stay usable in the template; whoever writes the
 * text out (the renderer, the class merge) calls this first.
 */
export function unescapeBraces(text: string): string {
  if (!text.includes('\\')) {
    return text;
  }
  return text.replaceAll(/\\([{}])/g, '$1');
}
