import { QuoteType, Tokenizer } from 'htmlparser2';

import { ESLINT_PLUGIN_VERSION } from '../version.js';

import type { TokenizerCallbacks } from 'htmlparser2';

type MoteJsAttribute = {
  /** Span of the whole attribute, name and quotes included. */
  loc: MoteJsLoc;
  name: string;
  range: [number, number];
  type: 'MoteJsAttribute';
  /** The value text without quotes; `null` for a bare `disabled`. */
  value: null | string;
};

type MoteJsChild = MoteJsElement | MoteJsText;

type MoteJsElement = {
  attributes: MoteJsAttribute[];
  children: MoteJsChild[];
  loc: MoteJsLoc;
  range: [number, number];
  tag: string;
  type: 'MoteJsElement';
};

type MoteJsLoc = {
  end: MoteJsPosition;
  start: MoteJsPosition;
};

type MoteJsPosition = {
  column: number;
  line: number;
};

type MoteJsProgram = {
  body: MoteJsChild[];
  comments: never[];
  loc: MoteJsLoc;
  range: [number, number];
  sourceType: 'module';
  tokens: never[];
  type: 'Program';
};

type MoteJsText = {
  loc: MoteJsLoc;
  range: [number, number];
  type: 'MoteJsText';
  value: string;
};

// Void elements never hold children; a stack frame for one would swallow the next element.
// The list is short on purpose: a mote-js template markup uses nothing beyond these.
const VOID_TAGS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
]);

function buildLoc(offsets: readonly number[], start: number, end: number): MoteJsLoc {
  return { end: offsetToPosition(offsets, end), start: offsetToPosition(offsets, start) };
}

function collectLineOffsets(code: string): number[] {
  const offsets = [0];
  for (let index = 0; index < code.length; index += 1) {
    if (code[index] === '\n') {
      offsets.push(index + 1);
    }
  }
  return offsets;
}

/** Binary search over the line-start table: the line a character offset falls into. */
function offsetToPosition(offsets: readonly number[], offset: number): MoteJsPosition {
  let low = 0;
  let high = offsets.length - 1;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if ((offsets[mid] ?? 0) <= offset) {
      low = mid;
    } else {
      high = mid - 1;
    }
  }
  return { column: offset - (offsets[low] ?? 0), line: low + 1 };
}

/**
 * The mote-js template AST: `Tokenizer`-driven, span-accurate, without the repair layer a browser
 * parser adds. Comments and doctypes are dropped — the tree only feeds the attribute rules,
 * which read elements and their attributes.
 */
function parseMoteJsTemplate(code: string): MoteJsProgram {
  const lineOffsets = collectLineOffsets(code);
  const root: MoteJsElement = {
    attributes: [],
    children: [],
    loc: buildLoc(lineOffsets, 0, code.length),
    range: [0, code.length],
    tag: '#root',
    type: 'MoteJsElement',
  };
  const stack: MoteJsElement[] = [root];

  let pendingTag = '';
  let pendingStart = 0;
  let pendingAttributes: MoteJsAttribute[] = [];
  let attrNameStart = -1;
  let attrNameEnd = -1;
  let attrValueStart = -1;
  let attrValueEnd = -1;
  let attrQuote = QuoteType.NoValue;

  function top(): MoteJsElement {
    return stack.at(-1) ?? root;
  }

  function addText(start: number, end: number): void {
    const node: MoteJsText = {
      loc: buildLoc(lineOffsets, start, end),
      range: [start, end],
      type: 'MoteJsText',
      value: code.slice(start, end),
    };
    top().children.push(node);
  }

  /** The quote type alone decides value presence: `disabled` has none, `disabled=""` has an empty one. */
  function flushAttribute(): void {
    if (attrNameStart < 0) {
      return;
    }
    const hasValue = attrQuote !== QuoteType.NoValue;
    let end = attrNameEnd;
    if (hasValue) {
      // Quoted values include the closing quote in the span; unquoted stop at the value end.
      end = attrQuote === QuoteType.Unquoted ? attrValueEnd : attrValueEnd + 1;
    }
    pendingAttributes.push({
      loc: buildLoc(lineOffsets, attrNameStart, end),
      name: code.slice(attrNameStart, attrNameEnd),
      range: [attrNameStart, end],
      type: 'MoteJsAttribute',
      value: hasValue ? code.slice(attrValueStart, attrValueEnd) : null,
    });
    attrNameStart = -1;
    attrValueStart = -1;
    attrQuote = QuoteType.NoValue;
  }

  function openElement(tagBodyEnd: number, isSelfClosed: boolean): void {
    if (!pendingTag) {
      return;
    }
    const element: MoteJsElement = {
      attributes: pendingAttributes,
      children: [],
      loc: buildLoc(lineOffsets, pendingStart, tagBodyEnd + 1),
      range: [pendingStart, tagBodyEnd + 1],
      tag: pendingTag,
      type: 'MoteJsElement',
    };
    top().children.push(element);
    pendingTag = '';
    pendingAttributes = [];
    if (!isSelfClosed && !VOID_TAGS.has(element.tag.toLowerCase())) {
      stack.push(element);
    }
  }

  /** Pops up to the matching open tag; a stray end tag leaves the tree as it stands. */
  function closeElement(start: number, end: number): void {
    const lower = code.slice(start, end).toLowerCase();
    let depth = -1;
    for (let index = stack.length - 1; index >= 1; index -= 1) {
      const frame = stack[index];
      if (frame?.tag.toLowerCase() === lower) {
        depth = index;
        break;
      }
    }
    if (depth < 0) {
      return;
    }
    while (stack.length > depth) {
      const popped = stack.pop();
      if (popped) {
        popped.range = [popped.range[0], end + 1];
        popped.loc = buildLoc(lineOffsets, popped.range[0], end + 1);
      }
    }
  }

  const callbacks: TokenizerCallbacks = {
    isInForeignContext() {
      return false;
    },
    onattribdata(start, endIndex) {
      attrValueStart = start;
      attrValueEnd = endIndex;
    },
    onattribend(quote) {
      attrQuote = quote;
      flushAttribute();
    },
    onattribentity() {
      // Named entities inside values are not decoded: spans come from the raw source.
    },
    onattribname(start, endIndex) {
      attrNameStart = start;
      attrNameEnd = endIndex;
    },
    oncdata(start, endIndex, endOffset) {
      addText(start, endIndex - endOffset);
    },
    onclosetag(start, endIndex) {
      closeElement(start, endIndex);
    },
    oncomment() {
      // HTML comments do not enter the AST.
    },
    ondeclaration() {
      // Doctype/declarations do not enter the AST.
    },
    onend() {
      // Tokenizer completion signal.
    },
    onopentagend(endIndex) {
      openElement(endIndex, false);
    },
    onopentagname(start, endIndex) {
      pendingTag = code.slice(start, endIndex);
      // The `<` sits one character before the name; the element span covers it.
      pendingStart = start - 1;
      pendingAttributes = [];
      attrNameStart = -1;
    },
    onprocessinginstruction() {
      // Processing instructions (<?… ?>) do not enter the AST.
    },
    onselfclosingtag(endIndex) {
      openElement(endIndex, true);
    },
    ontext(start, endIndex) {
      addText(start, endIndex);
    },
    ontextentity() {
      // Named entities in text are not decoded: spans come from the raw source.
    },
  };

  const tokenizer = new Tokenizer({ decodeEntities: false, recognizeSelfClosing: true }, callbacks);
  tokenizer.write(code);
  tokenizer.end();

  return {
    body: root.children,
    comments: [],
    loc: root.loc,
    range: root.range,
    sourceType: 'module',
    tokens: [],
    type: 'Program',
  };
}

const moteJsTemplateParser = {
  // ESLint ≥9.13 serializes the resolved config; a parser without `meta` is inlined verbatim and
  // its `parseForESLint` function crashes the dump. The identity lets ESLint reference the parser
  // by name/version instead of serializing it.
  meta: {
    name: '@mote-js/eslint-plugin/mote-js-template-parser',
    version: ESLINT_PLUGIN_VERSION,
  },
  parseForESLint(code: string): { ast: MoteJsProgram } {
    return { ast: parseMoteJsTemplate(code) };
  },
};

export type { MoteJsAttribute, MoteJsChild, MoteJsElement, MoteJsLoc, MoteJsPosition, MoteJsProgram, MoteJsText };
export { moteJsTemplateParser };
