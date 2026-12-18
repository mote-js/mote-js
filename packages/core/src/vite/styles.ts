/**
 * Scoped styles for a module folder (7).
 *
 * A module is a folder and its `index.css` belongs to its `index.html` (1.1): two files, one component, one
 * scope. Nothing is imported from the stylesheet into the markup and back — the build writes a marker
 * attribute into every element the template creates and the same marker into every selector the stylesheet
 * names, and the browser does the matching. That is the whole mechanism, which is why a stylesheet costs
 * nothing at run time and why a template rendered by hand stays unscoped: scoping is a build concern (7.1).
 *
 * The marker is an attribute (`data-m-<hash>`), not a class: `class` is the author's value, merged and
 * rewritten by reactive bindings, while an attribute is written once when the node is created (7.1). It goes
 * on every element the component creates rather than only the outermost one, so a descendant selector
 * (`.card .title`) still reaches what the component made and stops at what a child component made — the
 * isolation 7 asks for.
 *
 * `postcss` reads the stylesheet and `postcss-selector-parser` reads each selector, because a CSS selector is
 * not a regular-language problem: quotes, brackets, functional pseudo-classes and `@media` nesting all have
 * to survive the edit. `@keyframes` bodies and `:global()` selectors are left alone (7.3, 7.4).
 *
 * Which sheets are scoped is a second question, answered twice: a sheet is scoped when a template of the same
 * name sits beside it under one of the module folders, and it is global when its own name says so —
 * `global.css`, `theme.global.css` (7.1, 7.2).
 */

import { existsSync } from 'node:fs';
import path from 'node:path';
import postcss from 'postcss';
import selectorParser from 'postcss-selector-parser';

import { MoteError } from '../err-code/index.js';

import type { AnyNode, Rule as CssRule, Plugin } from 'postcss';
import type { Node as CssSelectorNode, Pseudo, Root, Selector } from 'postcss-selector-parser';
import type { TemplateElement, TemplateNode } from '../template/parse.js';

/** What `postcss-selector-parser` wants before it builds an attribute node; a bare `[name]` sets few fields. */
type AttributeArgs = Parameters<typeof selectorParser.attribute>[0];

type CssSyntaxLike = {
  readonly column?: number;
  readonly line?: number;
  readonly message?: string;
};

/**
 * A node one compound is built from: everything but the two kinds that hold other selectors.
 *
 * `Pseudo` is a container too — `:global(.a .b)` nests one — and still belongs to a compound, so the exclusion
 * is by the two wrapper kinds rather than by container-ness.
 */
type Leaf = Exclude<CssSelectorNode, Root | Selector>;

/**
 * The scopes this build hands out (7.1, 7.2).
 *
 * A folder list plus one name rule: a module's own stylesheet is scoped, and a sheet the author named
 * `*global.css` is not (7.2). The list is what makes a project's CSS outside the module folders — a reset in
 * `src/styles/reset.css` — global without a declaration: nothing scopes a sheet that no template of the same
 * name carries. The index is filled as files are asked about, so one folder keeps one marker for the life of
 * the build.
 */
export type ScopeIndex = {
  /** The scope of a module file, `null` when it is not one the build scopes. */
  of(file: string): null | string;
  /** Every scope handed out so far, for a manifest and for a test that wants to see the whole table. */
  scopes(): ReadonlyMap<string, string>;
};

export type ScopeIndexOptions = {
  /** Root-relative folders whose modules are scoped, posix (7.1). */
  dirs: readonly string[];
  /**
   * File existence, so a test can describe a folder it never wrote (7.1).
   *
   * Called with a path resolved against `root`, which is the only form `existsSync` answers for: a scan of
   * `src/pages` is relative to the project, and a request id from the plugin is already absolute.
   */
  exists?: (file: string) => boolean;
  /** Absolute project root. */
  root: string;
  /** The sibling markup of a stylesheet, when the project spells it differently than `index.html`. */
  template?: (cssFile: string) => string;
};

/** Tags that begin a document rather than a component, and so belong to the global stylesheet (7.2). */
const DOCUMENT_TAGS = new Set(['body', 'html']);

/** Pseudo-elements written with one colon, which parse as pseudo-classes but take no attribute after them. */
const LEGACY_ELEMENTS = new Set(['after', 'before', 'first-letter', 'first-line']);

/** At-rules whose block holds names rather than selectors: `from` and `to` must not become `from[data-m-x]`. */
const NAMED_BLOCKS = new Set(['-moz-keyframes', '-webkit-keyframes', 'font-feature-values', 'keyframes']);

/** The attribute a scope is written as, so `m-` marks framework output and `data-*` stays the author's (7.1). */
const SCOPE_PREFIX = 'data-m-';

/** Elements a stylesheet cannot style, so writing a marker into them would only add noise. */
const UNMARKED_TAGS = new Set([
  'base',
  'body',
  'head',
  'html',
  'link',
  'meta',
  'noscript',
  'script',
  'slot',
  'style',
  'title',
]);

/**
 * One parser per scope marker.
 *
 * A `Processor` is cheap to build and a file's worth of selectors would otherwise build one per rule; the map
 * holds one entry per component folder for the life of the process, which is the same order as the route table.
 */
const transforms = new Map<string, ReturnType<typeof selectorParser>>();

function buildScopeTransform(attr: string): ReturnType<typeof selectorParser> {
  const hit = transforms.get(attr);
  if (hit) {
    return hit;
  }
  const transform = selectorParser((selectors) => {
    selectors.each((complex) => {
      const globals = complex.nodes.filter(isGlobal);
      if (globals.length > 0) {
        // The author says this selector is not theirs (7.3): drop the wrapper and scope nothing in it.
        for (const global of globals) {
          const [first, ...rest] = global.nodes;
          // Unwrap rather than replace: the inner selector takes the wrapper's place and keeps its own spacing.
          if (first) {
            complex.insertAfter(global, first, ...rest);
          }
          global.remove();
        }
        return;
      }
      for (const compound of compounds(complex)) {
        if (shouldSkipCompound(compound, attr)) {
          continue;
        }
        const marker = (): ReturnType<typeof selectorParser.attribute> =>
          selectorParser.attribute({ attribute: attr, spaces: { before: '' } } as AttributeArgs);
        const element = compound.findIndex(isPseudoElement);
        // Before the pseudo-element, because `::before[data-m-x]` matches nothing (7.1).
        if (element < 0) {
          complex.insertAfter(compound[compound.length - 1]!, marker());
        } else {
          complex.insertBefore(compound[element]!, marker());
        }
      }
    });
  });
  transforms.set(attr, transform);
  return transform;
}

/** The runs of simple selectors between combinator nodes. */
function compounds(complex: Selector): Leaf[][] {
  const out: Leaf[][] = [[]];
  for (const node of complex.nodes) {
    if (node.type === 'combinator') {
      if (out[out.length - 1]!.length > 0) {
        out.push([]);
      }
      continue;
    }
    if (node.type === 'string' || node.type === 'comment') {
      continue;
    }
    out[out.length - 1]!.push(node as Leaf);
  }
  return out.filter((compound) => compound.length > 0);
}

export function createScopeIndex(options: ScopeIndexOptions): ScopeIndex {
  const byKey = new Map<string, string>();
  const byScope = new Map<string, string>();
  const exists = options.exists ?? ((file: string) => existsSync(file));

  return {
    of(file: string): null | string {
      const bare = toModuleFile(file.split('?')[0] ?? file);
      const ext = path.extname(bare).toLowerCase();
      if (ext !== '.html' && ext !== '.css') {
        return null;
      }
      // The name outranks the folder: a sheet the author called global is global inside a scoped folder (7.2).
      if (ext === '.css' && isGlobalCss(bare)) {
        return null;
      }
      if (!isUnderScopes(bare, options.root, options.dirs)) {
        return null;
      }
      // A stylesheet is scoped because a template of the same name exists to carry the marker; a stylesheet on
      // its own would mark nothing and be marked by nothing, which is how a project's CSS goes missing.
      if (ext === '.css' && !exists(path.resolve(options.root, siblingTemplate(bare, options.template)))) {
        return null;
      }

      const key = toScopeKey(bare, options.root);
      const known = byKey.get(key);
      if (known) {
        return known;
      }
      // Two folders whose keys land on one hash would share a scope and style each other's markup, so the one
      // that arrives second moves on until the value is free. Which one that is depends on request order —
      // the cost of a 1-in-2-billion case, paid rather than risking a marker that changed after it was written.
      let round = 0;
      let scope = hash36(key, round);
      while (byScope.has(scope)) {
        scope = hash36(key, (round += 1));
      }
      byKey.set(key, scope);
      byScope.set(scope, key);
      return scope;
    },
    scopes(): ReadonlyMap<string, string> {
      return new Map(byScope);
    },
  };
}

function hash36(key: string, round: number): string {
  let value = 2166136261;
  const text = round === 0 ? key : `${key}#${round}`;
  for (let i = 0; i < text.length; i += 1) {
    value ^= text.charCodeAt(i);
    value = Math.imul(value, 16777619) >>> 0;
  }
  return value.toString(36).padStart(6, 'a').slice(-6);
}

function isGlobal(node: CssSelectorNode): node is Pseudo {
  return node.type === 'pseudo' && node.value === ':global';
}

/**
 * Whether a stylesheet belongs to the document rather than to a module (7.2).
 *
 * The name says it, not the folder: `global.css` and `theme.global.css` are read as written, with no marker on
 * their selectors, wherever they sit. A name is the whole reason — scoping a sheet by its folder left every
 * project needing a second rule for the sheet that styles the site, and a rule about a folder is invisible to
 * someone reading the file they are editing.
 *
 * `.critical` is stripped first, so `theme.global.critical.css` is both things the author named: global, and
 * carried by every document.
 */
export function isGlobalCss(file: string): boolean {
  const name = (file.split('?')[0] ?? file).split(path.sep).join('/').split('/').pop() ?? '';
  const module = toModuleFile(name.toLowerCase());
  return module === 'global.css' || module.endsWith('.global.css');
}

/** A stylesheet whose block holds names (`from`, `50%`) rather than element selectors (7.1). */
function isInsideNamedBlock(rule: CssRule): boolean {
  // `parent` is typed as a container, which is wider than the node kinds this walk can meet.
  let node = rule.parent as AnyNode | undefined;
  while (node) {
    if (node.type === 'atrule' && NAMED_BLOCKS.has(node.name.toLowerCase())) {
      return true;
    }
    node = node.parent as AnyNode | undefined;
  }
  return false;
}

/** PostCSS keeps the colons in a pseudo's value, which is what tells `:hover` from `::before`. */
function isPseudoElement(node: CssSelectorNode): boolean {
  return node.type === 'pseudo' && (node.value.startsWith('::') || LEGACY_ELEMENTS.has(node.value.slice(1)));
}

/** Whether a file sits under one of the scoped folders (7.1). */
function isUnderScopes(file: string, root: string, dirs: readonly string[]): boolean {
  const absolute = path.resolve(root, file);
  return dirs.some((dir) => {
    const relative = path.relative(path.resolve(root, dir), absolute);
    return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
  });
}

/**
 * Where a start tag takes its marker, `null` when the element does not get one (7.1).
 *
 * An offset into the tag's own text rather than into the source, so a caller that rebuilds a document out of
 * slices — `transformIndexHtml` — can place the same marker without knowing the offsets of the whole file.
 */
export function markOffset(node: TemplateElement, attr: string): null | number {
  if (UNMARKED_TAGS.has(node.lowerTag)) {
    return null;
  }
  if (node.attributes.some((a) => a.lowerName === attr)) {
    return null;
  }
  return 1 + node.tag.length;
}

/**
 * The markup of a template with the scope written into it (7.1).
 *
 * Positions come from the parse, and the text goes in after the tag name rather than before `>`: a start tag
 * may end in `/>`, may end in whitespace, and may be the one the author wrote across three lines — the name
 * is the only place all three agree on. Sites are filled from the end so every offset stays valid.
 *
 * This runs on the compiled descriptor, after the diagnostics: a marker is not the author's text, and
 * inserting it earlier would point every message on a marked line at a column the editor does not show.
 */
export function markTemplate(source: string, nodes: readonly TemplateNode[], scope: string): string {
  const attr = scopeAttribute(scope);
  const marker = scopeMarker(scope);
  const sites: number[] = [];
  const walk = (list: readonly TemplateNode[]): void => {
    for (const node of list) {
      if (node.kind !== 'element') {
        continue;
      }
      const at = markOffset(node, attr);
      if (at !== null) {
        sites.push(node.start + at);
      }
      walk(node.children);
    }
  };
  walk(nodes);
  if (sites.length === 0) {
    return source;
  }
  let out = source;
  for (const at of sites.sort((a, b) => b - a)) {
    out = `${out.slice(0, at)} ${marker}${out.slice(at)}`;
  }
  return out;
}

/** The attribute name a scope is written as, in markup and in a selector alike (7.1). */
export function scopeAttribute(scope: string): string {
  return scope.startsWith(SCOPE_PREFIX) ? scope : `${SCOPE_PREFIX}${scope}`;
}

/**
 * A whole stylesheet, scoped (7.1).
 *
 * Rules inside `@media` and `@supports` are walked like any other, and a nested rule is scoped by its own
 * selector: an ancestor rule carries the marker too, so when the browser or `postcss-nesting` flattens
 * `.card { .title { … } }` the result is `.card[data-m-x] .title[data-m-x]` either way. That is why this
 * transform may run before the project's plugins, which is the order a `pre` plugin gets (7.3).
 */
export function scopeCss(css: string, scope: string, options: { file?: string } = {}): string {
  const attr = scopeAttribute(scope);
  // A plain visitor object, not a `postcss: true` factory: PostCSS calls anything carrying that flag, and an
  // object with a `postcssPlugin` name is what it walks (8.5).
  const plugin: Plugin = {
    postcssPlugin: 'mote-scope',
    Rule(rule) {
      if (isInsideNamedBlock(rule)) {
        return;
      }
      rule.selectors = rule.selectors.map((selector) => scopeSelector(selector, attr));
    },
  };
  try {
    return postcss([plugin]).process(css, { from: options.file ?? undefined }).css;
  } catch (error) {
    if (error instanceof MoteError) {
      throw error;
    }
    const where = error as CssSyntaxLike;
    throw new MoteError('E_CSS_SYNTAX', {
      column: where.column,
      detail: where.message ?? String(error),
      file: options.file,
      line: where.line,
    });
  }
}

/**
 * The marker as a template writes it: the scope's own name, and its hash as the value (7.1).
 *
 * A value, because 2.2 draws no attribute whose value is empty: a bare `data-m-abc123` written into a
 * template would be erased on its way through a render, leaving markup the sheet no longer matches. The
 * selector keeps asking only whether the name is there, so the value carries no meaning beyond surviving.
 */
export function scopeMarker(scope: string): string {
  const attr = scopeAttribute(scope);
  return `${attr}="${attr.slice(SCOPE_PREFIX.length)}"`;
}

/**
 * One selector, with the marker written into every compound it owns (7.1).
 *
 * A compound is a run of simple selectors with no combinator between them; each one gets the marker, which is
 * what keeps `.a .b` inside the component that wrote it. Three cases are deliberately left alone:
 * `&` (the parent rule is already marked), a document tag (`html`, `body`, `:root` — never part of a
 * template), and a compound that already carries this scope, so a second pass changes nothing.
 */
export function scopeSelector(selector: string, attribute: string): string {
  return buildScopeTransform(scopeAttribute(attribute)).processSync(selector);
}

/** Whether a compound must stay as written (7.1). */
function shouldSkipCompound(compound: Leaf[], attr: string): boolean {
  const head = compound[0]!;
  if (head.type === 'nesting') {
    return true;
  }
  if (head.type === 'tag' && DOCUMENT_TAGS.has(head.value)) {
    return true;
  }
  if (head.type === 'pseudo' && head.value === ':root') {
    return true;
  }
  return compound.some((node) => node.type === 'attribute' && node.attribute === attr);
}

/** The folder a module's markup sits in: `src/pages/blog/index.css` is owned by `src/pages/blog/index.html`. */
function siblingTemplate(cssFile: string, spell?: (cssFile: string) => string): string {
  if (spell) {
    return spell(cssFile);
  }
  return `${cssFile.slice(0, -'.css'.length)}.html`;
}

/**
 * The scope of one module file (7.1).
 *
 * The extension is dropped on purpose: `index.html` and `index.css` in one folder are one module, and hashing
 * the shared part of their names is what makes the two transforms agree without either one asking the other.
 * Six base36 characters of an FNV-1a hash: enough for a project's worth of folders, short enough to stay
 * readable in DevTools.
 */
export function styleScope(file: string, root = ''): string {
  return hash36(toScopeKey(toModuleFile(file), root), 0);
}

/**
 * The module a stylesheet belongs to (7.1, 7.4).
 *
 * `.critical` says how a sheet reaches the document — inlined into every one of them — and says nothing about
 * whose markup it styles: `index.critical.css` belongs to `index.html` the way `index.css` does, so both names
 * have to land on one scope or the sheet would mark selectors no element carries.
 */
function toModuleFile(file: string): string {
  return file.replace(/\.critical\.css$/i, '.css');
}

/** Folder and file name without the extension, posix and relative to the project (7.1). */
function toScopeKey(file: string, root: string): string {
  const absolute = path.resolve(root, file);
  const relative = root ? path.relative(root, absolute) : absolute;
  const posix = relative.split(path.sep).join('/').replaceAll('\\', '/');
  const dot = posix.lastIndexOf('.');
  return (dot < 0 ? posix : posix.slice(0, dot)).toLowerCase();
}

export { SCOPE_PREFIX };
