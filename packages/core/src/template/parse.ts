/**
 * Template parsing: `.html` source to an AST with exact offsets, plus the structural rules of 2.11.
 *
 * `htmlparser2` is used at the `Tokenizer` level rather than through `Parser`/`DomHandler`, and that
 * choice is load-bearing. The parser layer repairs input the way a browser would: an unclosed
 * `<div>` simply ends at the end of the file, a self-closed `<my-comp />` silently becomes an open
 * tag — and a template compiler must report exactly those cases instead of reconstructing them from a
 * corrected tree. The tokenizer hands over every token with its span, so a diagnostic points at the
 * characters the author wrote, and our own stack decides what is legal.
 *
 * Enforced here is syntax only. Anything that needs the component's props — "this attribute is
 * neither a DOM attribute nor a declared prop" (2.2) — is a checker concern, see `typecheck.ts`.
 */

import { QuoteType, Tokenizer } from 'htmlparser2';

import { ERROR_MESSAGES, MoteError } from '../err-code/index.js';
import { extractInterpolations, hasInterpolation, parseSignalPath, readSingleExpression } from './extract.js';
import {
  FOREIGN_TAGS,
  isCustomElementName,
  isKnownDomAttribute,
  NATIVE_TAGS,
  RAW_TEXT_TAGS,
  VOID_TAGS,
} from './html-data.js';

import type { TokenizerCallbacks } from 'htmlparser2';
import type { MoteErrorCode } from '../err-code/index.js';
import type { Interpolation } from './extract.js';

export type ExpressionRef = {
  attribute: null | TemplateAttribute;
  element: null | TemplateElement;
  expr: Interpolation;
  role: ExpressionRole;
};

/**
 * Why an expression exists, because the position decides how the checker emits it: an attribute part as
 * a string, a condition as a tested value, an event body and a key as statements of their own.
 */
export type ExpressionRole =
  'attribute' | 'event' | 'm-bind' | 'm-else-if' | 'm-for-source' | 'm-if' | 'm-key' | 'text';

export type ForBinding = {
  end: number;
  name: string;
  start: number;
};

export type ForDirective = {
  attribute: TemplateAttribute;
  /** The second name in `m-for="(item, index) of items"`, `null` when only one was written. */
  index: ForBinding | null;
  /** `item` in `m-for="item of items"`. */
  item: ForBinding;
  /** The collection expression with its span in the template. */
  source: { end: number; start: number; text: string };
};

export type KnownDirective = (typeof KNOWN_DIRECTIVES)[number];

export type ParsedTemplate = {
  diagnostics: TemplateDiagnostic[];
  /** Root-level elements: what a module's root consists of (2.9 counts them). */
  elements: TemplateElement[];
  file: string;
  nodes: TemplateNode[];
  source: string;
};

export type ParseOptions = {
  /** Template id, used in diagnostics and in the generated virtual file name. */
  file?: string;
  /** Keep comment nodes in the tree (2.12: dev keeps, production drops). Default `true`. */
  keepComments?: boolean | undefined;
};

export type TemplateAttribute = {
  end: number;
  /** The value when it is exactly one `{expr}` and nothing else (2.2). */
  expression: Interpolation | null;
  /** `false` for a bare `disabled`. */
  hasValue: boolean;
  /** `m-*` namespace, i.e. a directive rather than a rendered attribute (2.7). */
  isDirective: boolean;
  lowerName: string;
  /** Attribute name as written — `viewBox` keeps its case, `onclick` stays lower case (2.6). */
  name: string;
  parts: readonly Interpolation[];
  quote: 'double' | 'none' | 'single' | 'unquoted';
  /** Value text as written, without quotes; empty when there is no value. */
  raw: string;
  /** Span of the whole attribute, name and quotes included. */
  start: number;
  valueEnd: number;
  /** Span of the value text; both equal the position after the name when there is no value. */
  valueStart: number;
};

export type TemplateComment = {
  contentEnd: number;
  /** Inner span, without the delimiters. */
  contentStart: number;
  data: string;
  end: number;
  kind: 'comment';
  /** Full `<!-- ... -->` span. */
  start: number;
};

/** `<!doctype html>` and friends: the root document owns the whole page (1.1), so the doctype stays. */
export type TemplateDeclaration = {
  data: string;
  end: number;
  kind: 'declaration';
  start: number;
};

/** A problem in a template, positioned in the template source. */
export type TemplateDiagnostic = {
  code: MoteErrorCode;
  detail: string;
  end: number;
  file: string;
  /** Registry text plus what this site saw. */
  message: string;
  /** Where the diagnostic came from: our rules, or the TypeScript checker. */
  source: 'mote' | 'typescript';
  /** Offsets into the template source, `[start, end)`. */
  start: number;
  /** TypeScript's own error number, so a consumer can filter on it. */
  tsCode?: number;
};

export type TemplateDirectives = {
  bind: null | TemplateAttribute;
  else: null | TemplateAttribute;
  elseIf: null | TemplateAttribute;
  for: ForDirective | null;
  if: null | TemplateAttribute;
  key: null | TemplateAttribute;
  link: null | TemplateAttribute;
  /** `m-outlet`: where a layout hands its page to the router (2.13). */
  outlet: null | TemplateAttribute;
  slot: null | TemplateAttribute;
  /** `m-*` names outside the known set; each one is a diagnostic. */
  unknown: TemplateAttribute[];
};

export type TemplateElement = {
  attributes: TemplateAttribute[];
  children: TemplateNode[];
  directives: TemplateDirectives;
  end: number;
  /** Index of this element's own `</name>`, `-1` while it is still open. */
  endTagStart: number;
  /** Inside `<svg>`/`<math>`, where the HTML tables and the closing rule do not apply. */
  inForeignContext: boolean;
  /** Hyphenated name: a component rather than a native element. */
  isComponent: boolean;
  isVoid: boolean;
  kind: 'element';
  lowerTag: string;
  /** Written as `<x />`; legal for void tags and inside foreign content only. */
  selfClosed: boolean;
  start: number;
  /** Index just after `>` or `/>`. */
  startTagEnd: number;
  /** Tag as written, so `<BlogCard>` can be reported as not kebab-case (2.11). */
  tag: string;
};

export type TemplateNode = TemplateComment | TemplateDeclaration | TemplateElement | TemplateText;

export type TemplateText = {
  end: number;
  /** `false` inside a raw-text element, where `{}` is the block's own language. */
  interpolated: boolean;
  kind: 'text';
  /** `{}` pieces; one literal when the block carries no interpolation. */
  parts: readonly Interpolation[];
  /** Text as written, entities intact — decoding belongs to the renderer, which writes the output. */
  raw: string;
  start: number;
};

/** Directives the compiler knows. Anything else under `m-` is a typo, not a feature (2.11). */
const KNOWN_DIRECTIVES = [
  'm-if',
  'm-else-if',
  'm-else',
  'm-for',
  'm-key',
  'm-bind',
  'm-slot',
  'm-link',
  'm-outlet',
] as const;

const DIRECTIVE_SET: ReadonlySet<string> = new Set<string>(KNOWN_DIRECTIVES);

/**
 * Every expression of a parsed template, in document order.
 *
 * `role` says why the expression exists, because the same `{}` means different things in `href="{x}"`
 * (a string part), `disabled="{x}"` (truthiness) and `onclick="{x++}"` (a statement). `m-key` takes a
 * plain expression like the other directives do (2.7), so no site here rewrites what was written.
 */
export function collectExpressions(nodes: readonly TemplateNode[]): ExpressionRef[] {
  const out: ExpressionRef[] = [];
  const push = (
    expr: Interpolation,
    role: ExpressionRole,
    element: null | TemplateElement,
    attribute: null | TemplateAttribute,
  ): void => {
    out.push({ attribute, element, expr, role });
  };

  const visit = (list: readonly TemplateNode[], element: null | TemplateElement): void => {
    for (const node of list) {
      if (node.kind === 'text') {
        visitText(node, element);
        continue;
      }
      if (node.kind !== 'element') {
        continue;
      }
      visitAttributes(node);
      visitDirectives(node);
      visit(node.children, node);
    }
  };

  /** The attributes of one tag: a directive's value belongs to `visitDirectives`, an `on*` to neither (2.6). */
  function visitAttributes(el: TemplateElement): void {
    for (const attr of el.attributes) {
      if (attr.isDirective) {
        continue;
      }
      if (/^on[a-z]/.test(attr.lowerName)) {
        visitEvent(attr, el);
        continue;
      }
      for (const part of attr.parts) {
        if (part.kind === 'expression') {
          push(part, 'attribute', el, attr);
        }
      }
    }
  }

  /**
   * An event attribute: a `{}` body, a signal path handed over as written, or neither — in which case it is
   * HTML inline syntax the browser runs and there is nothing to compile (2.6).
   */
  function visitEvent(attr: TemplateAttribute, el: TemplateElement): void {
    const expr = attr.expression;
    if (expr) {
      push(expr, 'event', el, attr);
      return;
    }
    if (attr.hasValue && parseSignalPath(attr.raw)) {
      push(readDirectiveExpression(attr), 'event', el, attr);
    }
  }

  /** The value of every `m-*` that carries an expression; `m-else` carries none (2.7). */
  function visitDirectives(el: TemplateElement): void {
    const { bind, elseIf, for: forOf, if: cond, key } = el.directives;
    if (cond) {
      push(readDirectiveExpression(cond), 'm-if', el, cond);
    }
    if (elseIf) {
      push(readDirectiveExpression(elseIf), 'm-else-if', el, elseIf);
    }
    if (forOf) {
      push(forSourceExpression(forOf), 'm-for-source', el, forOf.attribute);
    }
    if (key) {
      push(readDirectiveExpression(key), 'm-key', el, key);
    }
    if (bind) {
      push(readDirectiveExpression(bind), 'm-bind', el, bind);
    }
  }

  /** The `{}` of a text node; a plain run of characters carries no expression at all (2.2). */
  function visitText(node: TemplateText, element: null | TemplateElement): void {
    if (!node.interpolated) {
      return;
    }
    for (const part of node.parts) {
      if (part.kind === 'expression') {
        push(part, 'text', element, null);
      }
    }
  }

  visit(nodes, null);
  return out;
}

function dropComments(nodes: TemplateNode[]): void {
  for (let i = nodes.length - 1; i >= 0; i -= 1) {
    const node = nodes[i];
    if (!node) {
      continue;
    }
    if (node.kind === 'comment') {
      nodes.splice(i, 1);
    } else if (node.kind === 'element') {
      dropComments(node.children);
    }
  }
}

/** Native event attributes of a tag: `on*`, lower case, per 2.6. */
export function eventAttributes(el: TemplateElement): TemplateAttribute[] {
  return el.attributes.filter((attr) => !attr.isDirective && /^on[a-z]/.test(attr.lowerName));
}

/** Index of the space that starts a depth-zero ` of ` separator, `-1` when there is none. */
function findOfOperator(raw: string): number {
  let depth = 0;
  let quote = '';
  for (let i = 0; i < raw.length; i += 1) {
    const c = raw[i] as string;
    if (quote !== '') {
      if (c === '\\') {
        i += 1;
      } else if (c === quote) {
        quote = '';
      }
      continue;
    }
    // A string, a nesting and the separator all begin with one character the scan reads (2.7).
    if (/["'`]/.test(c)) {
      quote = c;
      continue;
    }
    if (/[([{]/.test(c)) {
      depth += 1;
      continue;
    }
    if (/[)\]}]/.test(c)) {
      depth -= 1;
      continue;
    }
    if (depth === 0 && c === ' ' && /^ +of +/.test(raw.slice(i))) {
      return i;
    }
  }
  return -1;
}

/** Text a diagnostic carries: registry wording, then what this particular site saw. */
export function formatDiagnostic(code: MoteErrorCode, detail: string): string {
  const text: string = ERROR_MESSAGES[code];
  return detail ? `${code}: ${text} — ${detail}` : `${code}: ${text}`;
}

/**
 * The collection an `m-for` walks, as the expression the author wrote (2.7).
 *
 * `readDirectiveExpression` trims the value and takes its span from the quotes; a loop header keeps the
 * spacing of the source it was read out of, which is what makes an offset land on the same characters.
 */
function forSourceExpression(directive: ForDirective): Interpolation {
  const { source } = directive;
  return {
    contentEnd: source.end,
    contentStart: source.start,
    end: source.end,
    kind: 'expression',
    start: source.start,
    text: source.text,
  };
}

function isIdentifier(value: string): boolean {
  return /^[A-Za-z_$][\w$]*$/.test(value);
}

/**
 * Is this attribute a two-way binding: exactly one `{}` holding a signal path (2.3).
 *
 * `value="{email}"` and `value="{user.email}"` bind both ways; `value="{email + '@'}"` does not.
 */
export function isTwoWayBinding(attr: TemplateAttribute): null | readonly string[] {
  if (attr.lowerName !== 'value' && attr.lowerName !== 'checked' && attr.lowerName !== 'selected') {
    return null;
  }
  const expr = attr.expression;
  if (!expr) {
    return null;
  }
  return parseSignalPath(expr.text);
}

/**
 * Read `m-for="item of items"` / `m-for="(item, index) of items"` (2.7).
 *
 * The split happens on the ` of ` that sits at bracket depth zero, so a nested `for..of` or a string
 * containing " of " inside the source expression cannot steal the boundary.
 */
export function parseForValue(attr: TemplateAttribute): ForDirective | null {
  const { raw } = attr;
  const cut = findOfOperator(raw);
  if (cut < 0) {
    return null;
  }

  const left = raw.slice(0, cut).trim();
  const rightRaw = raw.slice(cut + 4);
  const rightTrimLead = rightRaw.length - rightRaw.trimStart().length;
  const sourceText = rightRaw.trim();
  if (!sourceText) {
    return null;
  }

  const names = (left.startsWith('(') && left.endsWith(')') ? left.slice(1, -1) : left)
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part !== '');
  if (names.length === 0 || names.length > 2) {
    return null;
  }
  const first = names[0];
  const second = names[1];
  if (!first || !isIdentifier(first)) {
    return null;
  }
  if (second !== undefined && !isIdentifier(second)) {
    return null;
  }

  const base = attr.valueStart;
  const itemOffset = raw.indexOf(first);
  const item: ForBinding = { end: base + itemOffset + first.length, name: first, start: base + itemOffset };
  let index: ForBinding | null = null;
  if (second) {
    const at = raw.indexOf(second, itemOffset + first.length);
    index = { end: base + at + second.length, name: second, start: base + at };
  }
  const sourceStart = base + cut + 4 + rightTrimLead;

  return {
    attribute: attr,
    index,
    item,
    source: { end: sourceStart + sourceText.length, start: sourceStart, text: sourceText },
  };
}

/**
 * Parse a template into an AST.
 *
 * Structural problems are collected, not thrown: one pass should tell the author everything the file
 * contains, and the caller decides whether to fail the build.
 */
export function parseTemplate(source: string, options: ParseOptions = {}): ParsedTemplate {
  const file = options.file ?? '<template>';
  const shouldKeepComments = options.keepComments ?? true;
  const diagnostics: TemplateDiagnostic[] = [];
  const parents = new Map<TemplateNode, TemplateElement>();

  const root: TemplateElement = newElement('');
  const stack: TemplateElement[] = [root];

  let pending: null | { nameEnd: number; start: number; tag: string } = null;
  let pendingAttrs: TemplateAttribute[] = [];
  let attrName: null | { end: number; name: string; start: number } = null;
  let attrValue: null | { end: number; raw: string; start: number } = null;
  let attrQuote: QuoteType = QuoteType.NoValue;
  const reportedIssues = new Set<number>();

  const report = (code: MoteErrorCode, start: number, end: number, detail: string): void => {
    diagnostics.push({
      code,
      detail,
      end: Math.max(start, end),
      file,
      message: formatDiagnostic(code, detail),
      source: 'mote',
      start,
    });
  };

  const top = (): TemplateElement => stack[stack.length - 1] ?? root;

  const addNode = (node: TemplateNode): void => {
    top().children.push(node);
    parents.set(node, top());
  };

  function newElement(tag: string): TemplateElement {
    return {
      attributes: [],
      children: [],
      directives: {
        bind: null,
        else: null,
        elseIf: null,
        for: null,
        if: null,
        key: null,
        link: null,
        outlet: null,
        slot: null,
        unknown: [],
      },
      end: source.length,
      endTagStart: -1,
      inForeignContext: false,
      isComponent: isCustomElementName(tag),
      isVoid: false,
      kind: 'element',
      lowerTag: tag.toLowerCase(),
      selfClosed: false,
      start: 0,
      startTagEnd: -1,
      tag,
    };
  }

  /** Raw-text bodies (`<script>`, `<style>`) are their own languages, not templates. */
  function isInterpolatedAt(parent: TemplateElement): boolean {
    if (parent.tag === '') {
      return true;
    }
    return !RAW_TEXT_TAGS.has(parent.lowerTag);
  }

  function reportInterpolationErrors(errors: readonly { detail: string; end: number; start: number }[]): void {
    for (const issue of errors) {
      if (reportedIssues.has(issue.start)) {
        continue;
      }
      reportedIssues.add(issue.start);
      report('E_INVALID_INTERPOLATION', issue.start, issue.end, issue.detail);
    }
  }

  /** `{}` closes correctly when empty, and still holds nothing to render or to check. */
  function reportEmptyExpressions(parts: readonly Interpolation[]): void {
    for (const part of parts) {
      if (part.kind !== 'expression' || part.text) {
        continue;
      }
      if (reportedIssues.has(part.start)) {
        continue;
      }
      reportedIssues.add(part.start);
      report('E_INVALID_INTERPOLATION', part.start, part.end, 'the {} holds no expression');
    }
  }

  function addText(start: number, end: number): void {
    const parent = top();
    const isInterpolated = isInterpolatedAt(parent);
    const last = parent.children[parent.children.length - 1];
    if (last && last.kind === 'text' && last.end === start && last.interpolated === isInterpolated) {
      last.raw += source.slice(start, end);
      last.end = end;
      const scan = extractInterpolations(last.raw, last.start);
      last.parts = scan.parts;
      reportInterpolationErrors(scan.errors);
      reportEmptyExpressions(scan.parts);
      return;
    }
    const raw = source.slice(start, end);
    const node: TemplateText = { end, interpolated: isInterpolated, kind: 'text', parts: [], raw, start };
    if (isInterpolated) {
      const scan = extractInterpolations(raw, start);
      node.parts = scan.parts;
      reportInterpolationErrors(scan.errors);
      reportEmptyExpressions(scan.parts);
    } else {
      node.parts = [{ end, kind: 'literal', start, text: raw }];
    }
    addNode(node);
  }

  function buildAttribute(value: null | { end: number; raw: string; start: number }): TemplateAttribute {
    if (!attrName) {
      throw new MoteError('E_INTERNAL', { stage: 'attribute-without-name' });
    }
    const { name } = attrName;
    const nameStart = attrName.start;
    const lower = name.toLowerCase();
    const quote = attrQuote;
    // An empty quoted value still calls `onattribdata` with a zero-length span, so the quote type
    // alone decides presence: `disabled` has no value, `disabled=""` has an empty one (2.2).
    const hasValue = quote !== QuoteType.NoValue;
    const valueStart = value ? value.start : nameStart + name.length;
    const valueEnd = value ? value.end : valueStart;
    const raw = value ? value.raw : '';

    let end: number;
    if (!hasValue) {
      end = nameStart + name.length;
    } else if (quote === QuoteType.Unquoted) {
      end = valueEnd;
    } else {
      end = valueEnd + 1;
    }

    // A directive value is expression source, never interpolated markup: `m-bind="{ class: 'x' }"` holds
    // the author's braces, so the scanner must not look at directives at all (2.5).
    const isDirective = lower.startsWith('m-');
    const scan = !isDirective && hasInterpolation(raw) ? extractInterpolations(raw, valueStart) : null;
    const parts: readonly Interpolation[] = scan
      ? scan.parts
      : [{ end: valueEnd, kind: 'literal', start: valueStart, text: raw }];
    if (scan) {
      reportInterpolationErrors(scan.errors);
      reportEmptyExpressions(scan.parts);
    }

    return {
      end,
      expression: readSingleExpression(parts),
      hasValue,
      isDirective,
      lowerName: lower,
      name,
      parts,
      quote: quoteName(quote),
      raw,
      start: nameStart,
      valueEnd,
      valueStart,
    };
  }

  function openElement(tagBodyEnd: number, isSelfClosed: boolean): void {
    if (!pending) {
      return;
    }
    const el = newElement(pending.tag);
    el.start = pending.start;
    el.startTagEnd = tagBodyEnd + 1;
    el.end = el.startTagEnd;
    el.attributes = pendingAttrs;
    el.isVoid = VOID_TAGS.has(el.lowerTag) && !el.isComponent;
    el.selfClosed = isSelfClosed;
    el.inForeignContext = FOREIGN_TAGS.has(el.lowerTag) || stack.some((frame) => frame.inForeignContext);
    pending = null;
    pendingAttrs = [];

    checkTagName(el);
    checkAttributes(el, isSelfClosed);
    addNode(el);

    if (isSelfClosed || el.isVoid) {
      return;
    }
    stack.push(el);
  }

  function closeElement(start: number, end: number): void {
    const tag = source.slice(start, end);
    const lower = tag.toLowerCase();

    if (VOID_TAGS.has(lower)) {
      report('E_STRAY_END_TAG', start - 2, end + 1, `</${tag}> closes a void element, which has no content`);
      return;
    }

    let depth = -1;
    for (let i = stack.length - 1; i >= 1; i -= 1) {
      if (stack[i]?.lowerTag === lower) {
        depth = i;
        break;
      }
    }

    if (depth < 0) {
      report('E_STRAY_END_TAG', start - 2, end + 1, `</${tag}> has no opening <${tag}>`);
      return;
    }

    // Everything opened after the match was left unclosed; report each, innermost first.
    for (let i = stack.length - 1; i > depth; i -= 1) {
      const unclosed = stack[i];
      const inner = stack[i - 1];
      if (!unclosed) {
        continue;
      }
      report(
        'E_UNCLOSED_ELEMENT',
        unclosed.start,
        unclosed.startTagEnd,
        `<${unclosed.tag}> is never closed — </${tag}> at offset ${start - 2} closes <${inner?.tag ?? ''}>`,
      );
    }
    if (depth < stack.length - 1) {
      report('E_MISMATCHED_END_TAG', start - 2, end + 1, `</${tag}> does not match the open <${top().tag}>`);
    }

    while (stack.length - 1 > depth) {
      const popped = stack.pop();
      if (popped) {
        popped.endTagStart = start - 2;
        popped.end = end + 1;
      }
    }
    const closed = stack.pop();
    if (closed) {
      closed.endTagStart = start - 2;
      closed.end = end + 1;
    }
  }

  function checkTagName(el: TemplateElement): void {
    if (el.inForeignContext) {
      return;
    }
    // A kebab-case name is a component when the registry has one and a custom element when it does not, so the
    // parser has nothing to say about either: the shape of the name is the whole of the rule (1.8, 2.11).
    if (isCustomElementName(el.tag)) {
      return;
    }
    if (NATIVE_TAGS.has(el.lowerTag)) {
      if (el.tag !== el.lowerTag) {
        report(
          'E_UNKNOWN_TAG',
          el.start,
          el.startTagEnd,
          `<${el.tag}>: markup is lower case, components are kebab-case (2.11)`,
        );
      }
      return;
    }
    // A name with capitals that is not kebab-case cannot be a component either.
    report(
      'E_UNKNOWN_TAG',
      el.start,
      el.startTagEnd,
      `<${el.tag}> is neither a native tag nor a kebab-case component name (2.11)`,
    );
  }

  function checkAttributes(el: TemplateElement, isSelfClosed: boolean): void {
    if (isSelfClosed && !el.isVoid && !el.inForeignContext) {
      report(
        'E_SELF_CLOSING_CONTAINER',
        el.start,
        el.startTagEnd,
        `<${el.tag} /> is a container; write <${el.tag}></${el.tag}> (2.11)`,
      );
    }

    const seen = new Set<string>();
    for (const attr of el.attributes) {
      checkAttribute(el, attr, seen);
    }

    checkButtonType(el);
  }

  /**
   * One attribute of one tag: the name first, then what the name means (2.2, 2.6, 2.11).
   *
   * A foreign context (svg, math) and a component tag both carry names this parser does not own — the first
   * has its own vocabulary, the second its declared props — so neither is asked about the DOM.
   */
  function checkAttribute(el: TemplateElement, attr: TemplateAttribute, seen: Set<string>): void {
    if (seen.has(attr.lowerName)) {
      report('E_DUPLICATE_ATTRIBUTE', attr.start, attr.end, `"${attr.name}" appears twice on one tag`);
      return;
    }
    seen.add(attr.lowerName);

    if (attr.isDirective) {
      checkDirective(el, attr);
      return;
    }
    if (el.inForeignContext) {
      return;
    }
    // Markup attributes are kebab-case: camelCase belongs to object keys (`m-bind`), not to the tag (2.2).
    if (attr.name !== attr.lowerName) {
      report(
        'E_CAMEL_CASE_ATTRIBUTE',
        attr.start,
        attr.end,
        `"${attr.name}" is written in camelCase; markup attributes are kebab-case (2.2)`,
      );
      return;
    }
    if (el.isComponent) {
      return;
    }
    if (!isKnownDomAttribute(attr.name)) {
      report(
        'E_UNKNOWN_ATTRIBUTE',
        attr.start,
        attr.end,
        `"${attr.name}" is not a known DOM attribute on <${el.lowerTag}> (2.2)`,
      );
      return;
    }
    if (/^on[a-z]/.test(attr.lowerName) && !attr.hasValue) {
      report(
        'E_EVENT_WITHOUT_VALUE',
        attr.start,
        attr.end,
        `"${attr.name}" needs a handler: a name, an expression, or inline JS (2.6)`,
      );
    }
  }

  /**
   * `type` is the one attribute whose absence changes behaviour rather than looks: a button inside a
   * form submits it. `m-bind` may carry the type, so a bound button is left to the checker.
   */
  function checkButtonType(el: TemplateElement): void {
    if (
      el.lowerTag !== 'button' ||
      el.inForeignContext ||
      el.directives.bind !== null ||
      el.attributes.some((attr) => attr.lowerName === 'type')
    ) {
      return;
    }
    report('E_BUTTON_WITHOUT_TYPE', el.start, el.startTagEnd, `<button> has to say which button it is`);
  }

  function checkDirective(el: TemplateElement, attr: TemplateAttribute): void {
    if (!DIRECTIVE_SET.has(attr.lowerName)) {
      report('E_UNKNOWN_DIRECTIVE', attr.start, attr.end, `"${attr.name}" is not a known directive`);
      el.directives.unknown.push(attr);
      return;
    }
    const key = attr.lowerName as KnownDirective;
    if (!hasPromisedValue(key, attr)) {
      return;
    }
    if (key === 'm-for') {
      bindForDirective(el, attr);
      return;
    }

    switch (key) {
      case 'm-bind':
        el.directives.bind = attr;
        return;
      case 'm-else':
        el.directives.else = attr;
        return;
      case 'm-else-if':
        el.directives.elseIf = attr;
        return;
      case 'm-if':
        el.directives.if = attr;
        return;
      case 'm-key':
        el.directives.key = attr;
        return;
      case 'm-link':
        el.directives.link = attr;
        return;
      case 'm-outlet':
        el.directives.outlet = attr;
        return;
      case 'm-slot':
        el.directives.slot = attr;
    }
  }

  /** `m-for` is the one directive whose value has a shape: the loop header is read before it is bound (2.7). */
  function bindForDirective(el: TemplateElement, attr: TemplateAttribute): void {
    const parsed = parseForValue(attr);
    if (!parsed) {
      report(
        'E_INVALID_DIRECTIVE',
        attr.start,
        attr.end,
        `"m-for" wants "item of source" or "(item, index) of source" (2.7), got "${attr.raw}"`,
      );
      return;
    }
    el.directives.for = parsed;
  }

  /**
   * Whether the attribute carries the value its name promises, which is the kind the name takes (2.11).
   *
   * `false` means the directive was reported and must not be bound: a flag with a value is a typo for the
   * directive that does take one, and a valueless `m-if` is a hole in the tree.
   */
  function hasPromisedValue(key: KnownDirective, attr: TemplateAttribute): boolean {
    const hasValue = attr.hasValue && attr.raw.trim() !== '';
    if (key === 'm-else' || key === 'm-link' || key === 'm-outlet') {
      if (hasValue) {
        report('E_INVALID_DIRECTIVE', attr.start, attr.end, `"${key}" is a flag and takes no value`);
        return false;
      }
      return true;
    }
    if (!hasValue) {
      report('E_INVALID_DIRECTIVE', attr.start, attr.end, `"${key}" needs a value`);
      return false;
    }
    return true;
  }

  /** Sibling rules (`m-else` needs a chain before it) and `<template m-slot>` once the tree exists. */
  function checkDirectivePlacement(nodes: readonly TemplateNode[]): void {
    for (const node of nodes) {
      if (node.kind !== 'element') {
        continue;
      }
      const { else: otherwise, elseIf, if: cond, slot } = node.directives;
      checkChainOnOneElement(cond, elseIf, otherwise);
      checkArmPredecessor(node, elseIf, otherwise);
      if (slot && node.lowerTag !== 'template') {
        report('E_INVALID_DIRECTIVE', slot.start, slot.end, `"m-slot" belongs on a <template> (2.10)`);
      }
      const loop = node.directives.for;
      if (loop && !node.directives.key) {
        const attr = loop.attribute;
        report('E_LOOP_WITHOUT_KEY', attr.start, attr.end, `<${node.lowerTag} m-for="${attr.raw}"> needs an m-key`);
      }
      checkRouting(node);
      checkDirectivePlacement(node.children);
    }
  }

  /** `m-else` and `m-else-if` continue a chain; on their own they start one, which nothing renders (2.7). */
  function checkArmPredecessor(
    node: TemplateElement,
    elseIf: null | TemplateAttribute,
    otherwise: null | TemplateAttribute,
  ): void {
    if (!elseIf && !otherwise) {
      return;
    }
    const before = previousElement(node);
    if (before?.directives.if || before?.directives.elseIf) {
      return;
    }
    const attr = (elseIf ?? otherwise) as TemplateAttribute;
    report(
      'E_INVALID_DIRECTIVE',
      attr.start,
      attr.end,
      `"${attr.lowerName}" has no "m-if" or "m-else-if" element before it (2.7)`,
    );
  }

  /** Two arms written on one element leave the chain with no order to test, so only the first is kept (2.7). */
  function checkChainOnOneElement(
    cond: null | TemplateAttribute,
    elseIf: null | TemplateAttribute,
    otherwise: null | TemplateAttribute,
  ): void {
    const chain = [cond, elseIf, otherwise].filter((attr): attr is TemplateAttribute => attr !== null);
    const first = chain[0];
    if (!first || chain.length < 2) {
      return;
    }
    for (const attr of chain.slice(1)) {
      report(
        'E_INVALID_DIRECTIVE',
        attr.start,
        attr.end,
        `"${attr.lowerName}" cannot sit on the same element as "${first.lowerName}"`,
      );
    }
  }

  /**
   * Where the two routing directives may stand (2.13).
   *
   * `m-link` is a promise about a click, so it needs the element that carries a destination; `m-outlet`
   * is a hole the router fills, so it must sit on a plain element the router can write children into,
   * and it must be written empty — content there would be markup the router quietly throws away.
   */
  function checkRouting(el: TemplateElement): void {
    const { link } = el.directives;
    if (link) {
      if (el.lowerTag !== 'a') {
        report('E_INVALID_DIRECTIVE', link.start, link.end, `"m-link" belongs on an <a>, not <${el.lowerTag}> (2.13)`);
      } else if (!hasAttr(el, 'href')) {
        report('E_INVALID_DIRECTIVE', link.start, link.end, `<a m-link> needs an href to navigate to (2.13)`);
      }
    }
    const { outlet } = el.directives;
    if (!outlet) {
      return;
    }
    if (el.isComponent) {
      report(
        'E_INVALID_DIRECTIVE',
        outlet.start,
        outlet.end,
        `"m-outlet" marks an element of the layout, not a component tag (2.13)`,
      );
      return;
    }
    if (el.isVoid || el.lowerTag === 'slot' || el.lowerTag === 'template') {
      report('E_INVALID_DIRECTIVE', outlet.start, outlet.end, `<${el.lowerTag}> cannot hold a page (2.13)`);
      return;
    }
    for (const child of el.children) {
      const isBlank = child.kind === 'comment' || (child.kind === 'text' && child.raw.trim() === '');
      if (!isBlank) {
        report(
          'E_INVALID_DIRECTIVE',
          outlet.start,
          outlet.end,
          `"m-outlet" is filled by the router, so its own element must be written empty (2.13)`,
        );
        return;
      }
    }
  }

  function hasAttr(el: TemplateElement, name: string): boolean {
    return el.attributes.some((a) => a.lowerName === name);
  }

  /** Whitespace-only text and comments do not break an `m-if`/`m-else` chain (2.7). */
  function previousElement(node: TemplateNode): null | TemplateElement {
    const parent = parents.get(node);
    if (!parent) {
      return null;
    }
    const siblings = parent.children;
    for (let i = siblings.indexOf(node) - 1; i >= 0; i -= 1) {
      const sibling = siblings[i];
      if (!sibling) {
        continue;
      }
      if (sibling.kind === 'comment') {
        continue;
      }
      if (sibling.kind === 'text' && sibling.raw.trim() === '') {
        continue;
      }
      return sibling.kind === 'element' ? sibling : null;
    }
    return null;
  }

  const cbs: TokenizerCallbacks = {
    isInForeignContext() {
      return stack.some((frame) => frame.inForeignContext);
    },
    onattribdata(start, end) {
      attrValue = { end, raw: source.slice(start, end), start };
    },
    onattribend(quote, _endIndex) {
      attrQuote = quote;
      pendingAttrs.push(buildAttribute(attrValue));
      attrName = null;
      attrValue = null;
    },
    onattribentity() {
      // Never called: the tokenizer runs with `decodeEntities: false`, so an attribute keeps its author's
      // spelling and `&amp;` stays the two characters the template was written with.
    },
    onattribname(start, end) {
      attrName = { end, name: source.slice(start, end), start };
      attrValue = null;
      attrQuote = QuoteType.NoValue;
    },
    oncdata(start, end, endOffset) {
      addText(start, end - endOffset);
    },
    onclosetag(start, end) {
      closeElement(start, end);
    },
    oncomment(start, end, endOffset) {
      const contentEnd = end - endOffset;
      const marker = source.lastIndexOf('<!--', start);
      const node: TemplateComment = {
        contentEnd,
        contentStart: start,
        data: source.slice(start, contentEnd),
        end: end + 1,
        kind: 'comment',
        start: marker < 0 ? start : marker,
      };
      if (shouldKeepComments) {
        addNode(node);
      }
    },
    ondeclaration(start, end) {
      const marker = source.lastIndexOf('<', start);
      // `end` is the position of `>`: the span of the node covers the delimiter too.
      addNode({
        data: source.slice(start, end),
        end: end + 1,
        kind: 'declaration',
        start: marker < 0 ? start : marker,
      });
    },
    onend() {
      // Nothing to settle: the tree is closed by `closeElement` as the tags arrive, and `parse` reads the stack
      // itself once the tokenizer stops.
    },
    onopentagend(endIndex) {
      openElement(endIndex, false);
    },
    onopentagname(start, end) {
      pending = { nameEnd: end, start: start - 1, tag: source.slice(start, end) };
      pendingAttrs = [];
    },
    onprocessinginstruction(start, end) {
      const marker = source.lastIndexOf('<', start);
      addNode({
        data: source.slice(start, end),
        end: end + 1,
        kind: 'declaration',
        start: marker < 0 ? start : marker,
      });
    },
    onselfclosingtag(endIndex) {
      openElement(endIndex, true);
    },
    ontext(start, end) {
      addText(start, end);
    },
    ontextentity() {
      // Never called, as with `onattribentity` — text reaches `ontext` exactly as it was typed.
    },
  };

  // The tokenizer is driven directly rather than through `Parser`, so the author's spelling of a tag or an
  // attribute survives; the case split this parser cares about is the `lower*` fields it fills itself.
  const tokenizer = new Tokenizer({ decodeEntities: false, recognizeSelfClosing: true }, cbs);
  tokenizer.write(source);
  tokenizer.end();

  // Anything still open ran out of file.
  while (stack.length > 1) {
    const open = stack.pop();
    if (open) {
      report(
        'E_UNCLOSED_ELEMENT',
        open.start,
        open.startTagEnd,
        `<${open.tag}> is never closed before the end of the file`,
      );
    }
  }

  checkDirectivePlacement(root.children);
  if (!shouldKeepComments) {
    dropComments(root.children);
  }

  const elements = root.children.filter((node): node is TemplateElement => node.kind === 'element');
  return { diagnostics, elements, file, nodes: root.children, source };
}

/** The delimiter the tokenizer saw, in the spelling the attribute node carries (2.2). */
function quoteName(quote: QuoteType): TemplateAttribute['quote'] {
  if (quote === QuoteType.NoValue) {
    return 'none';
  }
  if (quote === QuoteType.Unquoted) {
    return 'unquoted';
  }
  return quote === QuoteType.Single ? 'single' : 'double';
}

/**
 * Turn a directive value into an expression.
 *
 * A directive value is JS as written, with no delimiters around it and no interpolation inside (2.7):
 * `m-if="user"`, `m-bind="{ class: 'x' }"`. The braces of an object literal are the expression's own.
 */
export function readDirectiveExpression(attr: TemplateAttribute): Interpolation {
  const lead = attr.raw.length - attr.raw.trimStart().length;
  const text = attr.raw.trim();
  const contentStart = attr.valueStart + lead;
  return {
    contentEnd: contentStart + text.length,
    contentStart,
    end: attr.valueEnd,
    kind: 'expression',
    start: attr.valueStart,
    text,
  };
}

export { KNOWN_DIRECTIVES };
