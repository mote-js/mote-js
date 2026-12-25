/**
 * The render plan: template AST to the instructions both interpreters follow.
 *
 * Every semantic decision of the syntax spec is taken once, here, and shared by the server and the
 * client, which is what keeps the two in agreement — the criterion of step 4 is that `mount` after
 * `renderToString` binds to the nodes the server wrote instead of rebuilding them, and that only
 * holds if both sides walk the same tree and apply the same attribute rules.
 *
 * So this module decides, and never writes:
 *
 * - which `{}` is a text binding, which is an attribute part, and which value keeps its JS type
 *   because it is exactly one expression (2.2);
 * - truthiness versus string: the boolean-attribute table (2.2);
 * - two-way versus one-way for `value`/`checked`/`selected` and for `<textarea>` content (2.3, 2.4);
 * - `m-bind` spread, whose keys behave like written attributes and lose to them (2.5);
 * - event attributes split into a scope handler, a framework expression, or native inline markup (2.6);
 * - `m-if`/`m-else-if`/`m-else` chains as one branch step, `m-for` with its `m-key` (2.7);
 * - `class` as the mergeable attribute (2.8), `is` as the wrapper tag (2.9);
 * - slot content, with a whitespace-only or comment-only body counting as no slot (2.10);
 * - `m-outlet` as the element a router fills (2.13).
 *
 * A step carries a `site` number, unique inside one component's plan. The absolute id used in markup
 * markers is the instance path plus that number: instances of the same component share a plan and
 * must not share anchors, and an `m-for` item is an instance path of its own.
 */

import { MoteError } from '../err-code/index.js';
import { type Interpolation, unescapeBraces } from '../template/extract.js';
import { BOOLEAN_ATTRIBUTES } from '../template/html-data.js';
import { eventAttributes, isTwoWayBinding, readDirectiveExpression } from '../template/parse.js';
import { type Component, type ComponentDefinition, camelName, type Members } from './component.js';
import { compileEvent, compileExpression } from './eval.js';

import type {
  ForDirective,
  TemplateAttribute,
  TemplateElement,
  TemplateNode,
  TemplateText,
} from '../template/parse.js';
import type { Instance } from './scope.js';

/** What an attribute name means for the output (2.2, 2.8, 2.9). */
export type AttrRole = 'attr' | 'class' | 'is';

export type AttrSpec = {
  readonly boolean: boolean;
  /** Written without an expression: emitted as written, `''` for a bare `disabled` (2.2). */
  readonly constant: null | string;
  readonly dynamic: boolean;
  /** camelCase form, for prop matching (2.5). */
  readonly key: string;
  /** Name as it reaches the DOM: the written spelling (`viewBox` keeps its case). */
  readonly name: string;
  readonly parts: readonly Part[];
  readonly role: AttrRole;
  /** The value is exactly one `{}`: the result keeps its JS type (2.2). */
  readonly single: Expr | null;
  /** Signal path of a two-way binding (2.3), `null` when the binding is one-way. */
  readonly twoWay: null | readonly string[];
};

export type Branch = {
  readonly key: Expr | null;
  readonly site: number;
  readonly steps: readonly Step[];
  /** `null` for the `m-else` arm. */
  readonly test: Expr | null;
};

type BuildContext = {
  readonly component: Component;
  site: number;
  readonly source: string;
};

export type ComponentStep = {
  /**
   * Everything written on the tag that is not `class`, `is` or an event. Whether a name is a prop or a
   * DOM attribute settles at render time, once the child's scope exists (3, 2.9): a name the child
   * resolves is a prop, the rest fall through to its root or to the wrapper.
   */
  readonly attrs: readonly AttrSpec[];
  readonly bind: Expr | null;
  /** `class` on the tag, merged with the child's own (2.8). */
  readonly classAttr: AttrSpec | null;
  readonly component: Component;
  readonly events: readonly EventSpec[];
  readonly k: 'comp';
  readonly site: number;
  /** Slot content written between the tags, in the parent's scope (2.10). */
  readonly slots: Readonly<Record<string, readonly Step[]>>;
  readonly tag: string;
  /** `is` on the tag: the wrapper for a child without a single root element (2.9). */
  readonly wrapper: AttrSpec | null;
};

export type EachStep = {
  readonly index: null | string;
  readonly item: string;
  readonly k: 'each';
  readonly key: Expr | null;
  readonly site: number;
  readonly source: Expr;
  readonly steps: readonly Step[];
};

export type ElementStep = {
  readonly attrs: readonly AttrSpec[];
  /** The `m-bind` object expression (2.5). */
  readonly bind: Expr | null;
  readonly children: readonly Step[];
  readonly events: readonly EventSpec[];
  readonly k: 'el';
  /** `m-link`, claimed by the router (step 5). */
  readonly link: boolean;
  /**
   * `m-outlet`, the hole a layout leaves for its page (2.13).
   *
   * The plan only marks the element: what goes into it is the interpreter's business, because the server
   * splices markup while the client starts an instance of its own that has to be findable afterwards. Both
   * give it the element's own site id as instance path, which is why the ids agree without a shared call.
   */
  readonly outlet: boolean;
  /**
   * Children the HTML parser reads as characters rather than as markup: `<textarea>`, `<title>` (2.4).
   *
   * A marker written inside one would come back as part of its text, so an interpreter anchors a
   * binding of such content on the element instead: the server inlines the value without a comment, and
   * the client rewrites the content from the element it found by its own id.
   */
  readonly rawContent: boolean;
  /** `<script>`/`<style>`: children are text as written, braces included (2.1). */
  readonly rawText: boolean;
  readonly site: number;
  readonly tag: string;
  readonly voidElement: boolean;
};

/** An event attribute, resolved the way 2.6 splits the three forms. */
export type EventSpec = {
  /** Compiled body for `inline` (`onclick="{count++}"`). */
  readonly body: ((scope: object, event: unknown) => unknown) | null;
  /** The callable for `direct`. */
  readonly fn?: unknown;
  /**
   * `handler` for a scope name, `inline` for a `{}` the framework runs, `native` for a literal left to
   * the browser, and `direct` for a function that arrived through `m-bind` (2.5, 2.6).
   */
  readonly kind: 'direct' | 'handler' | 'inline' | 'native';
  /** Literal for `native`, left in the markup for the browser (2.6). */
  readonly literal: null | string;
  /** `click` for `onclick`. */
  readonly name: string;
  /** Scope path for `handler` (`onclick="save"`, `onclick="store.save"`). */
  readonly path: null | readonly string[];
};

/** A compiled expression with the position it was written at. */
export type Expr = {
  readonly at: number;
  readonly run: (scope: object) => unknown;
  readonly text: string;
};

/**
 * What an interpreter walks: an instance, the scope its expressions read, and the slots its parent gave.
 *
 * A frame changes inside `m-for` (the item scope and the item path) and at a component boundary (another
 * instance, its own slots), while the instance stays the owner of signals, effects and the snapshot.
 */
export type Frame = {
  readonly instance: Instance;
  readonly path: string;
  readonly scope: Members;
  /** Slot content by name, in the parent's scope (2.10); `null` for a component nobody passed content to. */
  readonly slots: null | Readonly<Record<string, SlotContent>>;
};

export type IfStep = {
  readonly branches: readonly Branch[];
  readonly k: 'if';
  readonly site: number;
};

/**
 * What a parent puts on a child that has one root element (2.6, 2.8, 2.9).
 *
 * The child draws its own root, so the inherited names have to reach the child's pass rather than be
 * patched from outside: a `class` written on the tag merges with the child's own, and both sides of
 * that merge are reactive. An empty `inherit` means the component tag stood alone.
 */
export type Inherit = {
  /** Fall-through attributes written on the tag, `class` and `is` excluded. */
  readonly attrs: readonly AttrSpec[];
  /** The `m-bind` object of the tag: its keys are routed on every pass, not only the first (2.5). */
  readonly bind: Expr | null;
  /** `class` on the component tag (2.8). */
  readonly class: AttrSpec | null;
  /** Events written on the component tag; the child's root element carries the listeners (2.6). */
  readonly events: readonly EventSpec[];
  /** Parent instance path, for the marker ids the inherited expressions belong to. */
  readonly path: string;
  /** Parent scope the inherited expressions read. */
  readonly scope: Members;
  /**
   * Names the child took as props, lower-cased (2.9). A `m-bind` key here belongs to the child's scope
   * and must not reach the element, and the same set keeps an update from re-placing a settled name.
   */
  readonly skip: ReadonlySet<string>;
};

/**
 * A click on an `<a m-link>` (2.13, 5).
 *
 * The renderer knows the flag, not the router: it calls whatever `mount` was handed. Returning `false` means
 * "the navigation did not happen here", and the browser follows the href as it would for a plain link —
 * which is how a route the client does not know still reaches the server. A handler that navigates and answers
 * nothing is the ordinary one, so the union keeps `void`.
 */
// eslint-disable-next-line @typescript-eslint/no-invalid-void-type -- a handler that navigates has no value to answer with.
export type LinkHandler = (href: string, element: Element, event: Event) => boolean | void;

/**
 * What an `m-outlet` element renders inside it (2.13).
 *
 * A layout owns the element, the router owns the content: the page, or the next layout down. The props are
 * what the router hands over — the matched params and the current url — and on the client `onMount` reports
 * the instance back, because the router has to find it again to update or dispose just this level.
 */
export type OutletContent = {
  readonly component: Component | ComponentDefinition;
  /** Client only: the instance the attach or the create path started, and the outlet element holding it. */
  readonly onMount?: (instance: Instance, element: Element) => void;
  readonly props?: Members;
};

/**
 * Answers what goes into each `m-outlet` the walk reaches (2.13).
 *
 * One resolver covers the whole chain because it is asked top-down and `depth` says where it is: the router
 * answers with `levels[depth + 1]` and neither interpreter has to hand a site number back to it. `null` left
 * is what an unresolved outlet looks like, so a layout renders as an empty shell rather than as an error.
 */
export type OutletResolver = (outlet: OutletSite) => null | OutletContent | undefined;

/** Where the walk reached an outlet: the element's id, and how many outlets above it this one is. */
export type OutletSite = {
  /** Outlets counted from the root of this render: the nesting of the layout chain (5). */
  readonly depth: number;
  /** The outlet element's own id, which doubles as the child's instance path. */
  readonly id: string;
  /** Instance path of the layout that owns the element. */
  readonly path: string;
  readonly site: number;
};

/** One piece of a text run or an attribute value. */
export type Part =
  | { readonly expr: Expr; readonly kind: 'dyn'; readonly site: number }
  | { readonly kind: 'lit'; readonly text: string };

export type RawStep = {
  readonly html: string;
  readonly k: 'raw';
  /** What the markup is: a kept comment, a doctype, or text written inside a raw-text element. */
  readonly kind: 'comment' | 'declaration' | 'text';
};

/** Slot content the parent handed down (2.10): steps of the parent's plan, read in the parent's scope. */
export type SlotContent = {
  readonly path: string;
  readonly scope: Members;
  readonly steps: readonly Step[];
};

export type SlotStep = {
  readonly fallback: readonly Step[];
  readonly k: 'slot';
  readonly name: string;
  readonly site: number;
};

export type Step = ComponentStep | EachStep | ElementStep | IfStep | RawStep | SlotStep | TextStep;

export type TemplatePlan = {
  readonly component: Component;
  /** One past the last site number, so an interpreter can size its tables. */
  readonly sites: number;
  readonly steps: readonly Step[];
};

export type TextStep = {
  readonly dynamic: boolean;
  readonly k: 'text';
  readonly parts: readonly Part[];
  /** Two-way content of `<textarea>` (2.4): the path to write back to. */
  readonly twoWay: null | readonly string[];
};

/**
 * Attribute marking an element as having something left for the client to bind (4).
 *
 * Part of the plan's contract rather than of either interpreter: the server writes it, the client reads
 * it, and a third module (the router of step 5) has to know the name to find the tags it claims.
 */
const HYDRATION_ATTR = 'data-m-h';

const plans = new WeakMap<Component, TemplatePlan>();

function buildAttrSpec(attr: TemplateAttribute, ctx: BuildContext): AttrSpec {
  const parts: Part[] = [];
  let isDynamic = false;
  for (const part of attr.parts) {
    if (part.kind === 'literal') {
      const text = unescapeBraces(part.text);
      if (text !== '') {
        parts.push({ kind: 'lit', text });
      }
      continue;
    }
    isDynamic = true;
    parts.push({ expr: buildExpr(part), kind: 'dyn', site: nextSite(ctx) });
  }
  return {
    boolean: BOOLEAN_ATTRIBUTES.has(attr.lowerName),
    // A value written without an expression is what it says: `attr=""` and a bare `attr` are both the
    // empty string, and 2.2 reads that as presence for a boolean name.
    constant: isDynamic ? null : attr.raw,
    dynamic: isDynamic,
    key: camelName(attr.lowerName),
    name: attr.name,
    parts,
    // `class` and `is` are merged by name, so the role is the name; anything else is written as itself (2.2).
    role: attr.lowerName === 'class' || attr.lowerName === 'is' ? attr.lowerName : 'attr',
    single: attr.expression ? buildExpr(attr.expression) : null,
    twoWay: isTwoWayBinding(attr),
  };
}

function buildExpr(part: Interpolation): Expr {
  const at = part.contentStart ?? part.start;
  return { at, run: compileExpression(part.text, at), text: part.text };
}

/** The plan for a component, built once per definition and shared by every instance. */
export function buildPlan(component: Component): TemplatePlan {
  const hit = plans.get(component);
  if (hit) {
    return hit;
  }
  const ast = component.ast();
  const ctx: BuildContext = { component, site: 0, source: ast.source };
  // The steps claim their sites first, so `ctx.site` is read after the walk: a sorted literal would read it as zero.
  const steps = buildSteps(ast.nodes, ctx);
  const plan: TemplatePlan = { component, sites: ctx.site, steps };
  plans.set(component, plan);
  return plan;
}

/**
 * Children to steps.
 *
 * An `m-if` arm collects its following `m-else-if`/`m-else` siblings into one branch step, and the
 * whitespace between the arms is dropped: it separates alternatives rather than words. Anywhere else
 * whitespace is content and stays.
 */
function buildSteps(nodes: readonly TemplateNode[], ctx: BuildContext): Step[] {
  const out: Step[] = [];
  for (let i = 0; i < nodes.length; i += 1) {
    const node = nodes[i]!;
    if (node.kind === 'comment' || node.kind === 'declaration') {
      out.push({ html: written(node, ctx), k: 'raw', kind: node.kind });
      continue;
    }
    if (node.kind === 'text') {
      out.push(textStep(node, false, ctx));
      continue;
    }
    if (node.directives.else || node.directives.elseIf) {
      throw new MoteError('E_INVALID_DIRECTIVE', {
        attribute: node.directives.else ? 'm-else' : 'm-else-if',
        detail: 'there is no m-if before it (2.7)',
      });
    }
    if (node.directives.for) {
      // `m-for` first, so that an `m-if` written on the same tag is tested per item (2.7).
      out.push(eachStep(node, node.directives.for, ctx));
      continue;
    }
    if (node.directives.if) {
      const arms = collectArms(nodes, i + 1);
      i = arms.after - 1;
      out.push(ifStep([node, ...arms.chain], ctx));
      continue;
    }
    out.push(elementStep(node, ctx));
  }
  return out;
}

/**
 * What sits inside an element (2.4).
 *
 * A `<script>` or `<style>` keeps its children as one raw run, since a parser reads their characters as
 * text; a `<textarea>` holds a value rather than markup; anything else is walked as steps of its own.
 */
function childrenOf(el: TemplateElement, ctx: BuildContext, isRawText: boolean): Step[] {
  if (isRawText) {
    const html = el.children.map((child) => (child.kind === 'text' ? child.raw : written(child, ctx))).join('');
    return [{ html, k: 'raw', kind: 'text' }];
  }
  return el.lowerTag === 'textarea' ? textChildren(el, ctx) : buildSteps(el.children, ctx);
}

/**
 * The `m-else-if`/`m-else` arms following an `m-if`, and the index the outer loop continues from.
 *
 * Whitespace between the arms separates alternatives rather than words, so it is walked over; any other
 * text ends the chain, and the caller renders what is left on its own (2.7).
 */
function collectArms(nodes: readonly TemplateNode[], from: number): { after: number; chain: TemplateElement[] } {
  const chain: TemplateElement[] = [];
  let after = from;
  while (after < nodes.length) {
    const sibling = nodes[after]!;
    if (sibling.kind === 'comment') {
      after += 1;
      continue;
    }
    if (sibling.kind === 'text') {
      if (!isWhitespace(sibling.raw) || !mayContinueArm(nodes, after + 1)) {
        break;
      }
      after += 1;
      continue;
    }
    // Only an element can be an arm: a declaration ends the chain.
    if (sibling.kind !== 'element' || (!sibling.directives.else && !sibling.directives.elseIf)) {
      break;
    }
    chain.push(sibling);
    after += 1;
  }
  return { after, chain };
}

function collectEvents(el: TemplateElement): EventSpec[] {
  const out: EventSpec[] = [];
  for (const attr of eventAttributes(el)) {
    const inline = attr.expression;
    const name = attr.lowerName.slice(2);
    if (inline) {
      out.push({
        body: compileEvent(inline.text, inline.contentStart ?? inline.start),
        kind: 'inline',
        literal: null,
        name,
        path: null,
      });
      continue;
    }
    if (!attr.hasValue || attr.raw.trim() === '') {
      throw new MoteError('E_EVENT_WITHOUT_VALUE', { attribute: attr.name });
    }
    const path = parseSignalText(attr.raw.trim());
    if (path) {
      out.push({ body: null, kind: 'handler', literal: null, name, path });
      continue;
    }
    // Anything else is HTML inline syntax: the browser runs it, we only write the attribute (2.6).
    out.push({ body: null, kind: 'native', literal: attr.raw, name, path: null });
  }
  return out;
}

/**
 * Slot content of a component tag (2.10).
 *
 * `<template m-slot="name">` fills a named slot, everything else is the default one, and an empty or
 * whitespace-and-comments-only body is no slot at all so that the child keeps its fallback.
 */
function collectSlots(el: TemplateElement, ctx: BuildContext): Record<string, readonly Step[]> {
  const slots: Record<string, Step[]> = {};
  const add = (name: string, steps: readonly Step[]): void => {
    if (steps.length === 0) {
      return;
    }
    (slots[name] ??= []).push(...steps);
  };
  for (const child of el.children) {
    if (child.kind === 'text') {
      if (!isWhitespace(child.raw)) {
        add('default', [textStep(child, false, ctx)]);
      }
      continue;
    }
    if (child.kind !== 'element') {
      continue;
    }
    const named = child.directives.slot;
    if (named && child.lowerTag === 'template') {
      add(slotName(named), buildSteps(child.children, ctx));
      continue;
    }
    if (named) {
      throw new MoteError('E_INVALID_DIRECTIVE', {
        attribute: 'm-slot',
        detail: `<${child.tag}>: a slot name goes on a <template> (2.10)`,
      });
    }
    add('default', [elementStep(child, ctx)]);
  }
  return slots;
}

function componentStep(el: TemplateElement, ctx: BuildContext): Step {
  const component = ctx.component.resolve(el.lowerTag);
  // A kebab-case name no folder and no registration claims is a custom element, and the browser is the one
  // that knows what to do with it: its attributes and children are written out like any element's (1.8).
  if (!component) {
    return plainElementStep(el, ctx);
  }
  const attrs: AttrSpec[] = [];
  let classAttr: AttrSpec | null = null;
  let wrapper: AttrSpec | null = null;
  let bind: Expr | null = null;
  for (const attr of el.attributes) {
    if (attr.isDirective) {
      if (attr === el.directives.bind) {
        bind = buildExpr(readDirectiveExpression(attr));
      }
      continue;
    }
    if (isEvent(attr)) {
      continue;
    }
    const spec = buildAttrSpec(attr, ctx);
    if (spec.role === 'class') {
      classAttr = spec;
    } else if (spec.role === 'is') {
      wrapper = spec;
    } else {
      attrs.push(spec);
    }
  }
  return {
    attrs,
    bind,
    classAttr,
    component,
    events: collectEvents(el),
    k: 'comp',
    site: nextSite(ctx),
    slots: collectSlots(el, ctx),
    tag: el.tag,
    wrapper,
  };
}

/** `m-for`: the element repeats, so the loop owns the element step (2.7). */
function eachStep(el: TemplateElement, each: ForDirective, ctx: BuildContext): EachStep {
  const site = nextSite(ctx);
  const body = elementStep(el, ctx);
  // `m-for` with `m-if` on one tag is a filter: the test belongs to the item, so it wraps the body.
  const condition = el.directives.if ?? el.directives.elseIf ?? null;
  let steps: Step[] = [body];

  if (condition) {
    // The wrapper claims its site before the branch does, so both numbers are taken outside the literal.
    const wrapper = nextSite(ctx);
    const branch: Branch = {
      key: null,
      site: nextSite(ctx),
      steps: [body],
      test: buildExpr(readDirectiveExpression(condition)),
    };
    steps = [{ branches: [branch], k: 'if', site: wrapper }];
  }

  return {
    index: each.index ? each.index.name : null,
    item: each.item.name,
    k: 'each',
    key: el.directives.key ? buildExpr(readDirectiveExpression(el.directives.key)) : null,
    site,
    source: {
      at: each.source.start,
      run: compileExpression(each.source.text, each.source.start),
      text: each.source.text,
    },
    steps,
  };
}

/**
 * The element step.
 *
 * Directives are not read here: `m-if`, `m-for` and `m-else*` become the steps wrapping this one, and
 * `elementStep` only ever sees an element whose directives have already been turned into structure.
 * Leaving them in `el.directives` is harmless because no attribute of a directive name is emitted.
 */
function elementStep(el: TemplateElement, ctx: BuildContext): Step {
  if (el.isComponent) {
    return componentStep(el, ctx);
  }
  return plainElementStep(el, ctx);
}

/** The steps that make a structure a root: a comment or inert whitespace is not one. */
function filterRoots(steps: readonly Step[]): Step[] {
  return steps.filter((step) => {
    if (step.k === 'raw') {
      return false;
    }
    if (step.k === 'text') {
      return step.parts.some((part) => part.kind === 'dyn' || part.text.trim() !== '');
    }
    return true;
  });
}

function findOutlet(steps: readonly Step[]): null | number {
  for (const step of steps) {
    if (step.k === 'el') {
      if (step.outlet) {
        return step.site;
      }
      const inner = findOutlet(step.children);
      if (inner !== null) {
        return inner;
      }
      continue;
    }
    if (step.k === 'if') {
      for (const branch of step.branches) {
        const inner = findOutlet(branch.steps);
        if (inner !== null) {
          return inner;
        }
      }
      continue;
    }
    if (step.k === 'each') {
      const inner = findOutlet(step.steps);
      if (inner !== null) {
        return inner;
      }
    }
  }
  return null;
}

function ifStep(chain: readonly TemplateElement[], ctx: BuildContext): IfStep {
  const site = nextSite(ctx);
  const branches: Branch[] = [];
  for (const el of chain) {
    const { else: otherwise, elseIf, for: each, if: test, key } = el.directives;
    const condition = test ?? elseIf ?? null;
    branches.push({
      key: key ? buildExpr(readDirectiveExpression(key)) : null,
      site: nextSite(ctx),
      steps: [each ? eachStep(el, each, ctx) : elementStep(el, ctx)],
      test: !otherwise && condition ? buildExpr(readDirectiveExpression(condition)) : null,
    });
  }
  return { branches, k: 'if', site };
}

function isEvent(attr: TemplateAttribute): boolean {
  return !attr.isDirective && /^on[a-z]/.test(attr.lowerName);
}

function isWhitespace(text: string): boolean {
  return text.trim() === '';
}

/** Is the arm of a chain still coming after this position? */
function mayContinueArm(nodes: readonly TemplateNode[], from: number): boolean {
  for (let i = from; i < nodes.length; i += 1) {
    const node = nodes[i]!;
    if (node.kind === 'comment') {
      continue;
    }
    if (node.kind === 'text') {
      if (isWhitespace(node.raw)) {
        continue;
      }
      return false;
    }
    return node.kind === 'element' && (node.directives.else !== null || node.directives.elseIf !== null);
  }
  return false;
}

function nextSite(ctx: BuildContext): number {
  return ctx.site++;
}

/**
 * The site number of a component's `m-outlet` element, `null` when the template has none (2.13).
 *
 * The router needs it to name the instance path the child gets — the same arithmetic both interpreters
 * do internally — and to report a layout that swallows its page instead of complaining at render time.
 * Document order decides when a template marks more than one element: the first is the outlet.
 */
export function outletSite(component: Component): null | number {
  return findOutlet(buildPlan(component).steps);
}

/** `identifier(.identifier)*` or null — the textual test 2.3 makes without a type checker. */
function parseSignalText(text: string): null | readonly string[] {
  return /^[A-Za-z_$][\w$]*(?:\s*\.\s*[A-Za-z_$][\w$]*)*$/.test(text)
    ? text.split('.').map((part) => part.trim())
    : null;
}

/** An element the framework draws itself rather than delegates: a native tag, a `<slot>`, a custom element (1.8). */
function plainElementStep(el: TemplateElement, ctx: BuildContext): Step {
  if (el.lowerTag === 'slot') {
    // The slot is marked before its fallback content is walked, so the site is taken outside the literal.
    const site = nextSite(ctx);
    const name = el.attributes.find((one) => one.lowerName === 'name')?.raw.trim() || 'default';
    const fallback = buildSteps(el.children, ctx);
    return { fallback, k: 'slot', name, site };
  }

  const isRawText = el.lowerTag === 'script' || el.lowerTag === 'style';
  const attrs: AttrSpec[] = [];
  let bind: Expr | null = null;
  for (const attr of el.attributes) {
    if (attr.isDirective) {
      if (attr === el.directives.bind) {
        bind = buildExpr(readDirectiveExpression(attr));
      }
      continue;
    }
    if (isEvent(attr)) {
      continue;
    }
    attrs.push(buildAttrSpec(attr, ctx));
  }

  // The element is marked before its children claim sites, so the number is taken outside the literal.
  const site = nextSite(ctx);

  return {
    attrs,
    bind,
    children: childrenOf(el, ctx, isRawText),
    events: collectEvents(el),
    k: 'el',
    link: el.directives.link !== null,
    outlet: el.directives.outlet !== null,
    rawContent: isRawText || el.lowerTag === 'textarea' || el.lowerTag === 'title',
    rawText: isRawText,
    site,
    tag: el.tag,
    voidElement: el.isVoid,
  };
}

/**
 * The child's single root element, `null` when its own template has several roots (2.9).
 *
 * Comments and whitespace do not count as roots: a template that is one element plus a comment above it
 * still has a single root, which is what an author means. A template whose root is another component is
 * not one — that component's root is inside a plan of its own, so the attributes of the outer tag go to
 * the wrapper rather than being threaded through two render passes.
 */
export function singleRootElement(component: Component): ElementStep | null {
  const steps = filterRoots(buildPlan(component).steps);
  if (steps.length !== 1) {
    return null;
  }
  const only = steps[0]!;
  return only.k === 'el' ? only : null;
}

function slotName(attr: TemplateAttribute): string {
  return attr.raw.trim() === '' ? 'default' : attr.raw.trim();
}

/** `<textarea>` content that is a single `{}` is the model, not the text (2.4). */
function textChildren(el: TemplateElement, ctx: BuildContext): Step[] {
  return el.children.map((child) => {
    if (child.kind === 'text') {
      return textStep(child, true, ctx);
    }
    // Markup inside a textarea is text to the browser; keep its characters.
    return { html: written(child, ctx), k: 'raw', kind: 'text' };
  });
}

function textStep(node: TemplateText, isInsideTextarea: boolean, ctx: BuildContext): Step {
  const parts: Part[] = [];
  let isDynamic = false;
  const lit = (text: string): void => {
    const last = parts[parts.length - 1];
    // Adjacent literals are one text node in the DOM, so they have to be one part in the plan: the
    // client consumes a text step node by node and would otherwise look for a second node that never
    // exists.
    if (last && last.kind === 'lit') {
      parts[parts.length - 1] = { kind: 'lit', text: last.text + text };
      return;
    }
    parts.push({ kind: 'lit', text });
  };
  if (node.interpolated) {
    for (const part of node.parts) {
      if (part.kind === 'literal') {
        const text = unescapeBraces(part.text);
        if (text !== '') {
          lit(text);
        }
        continue;
      }
      isDynamic = true;
      parts.push({ expr: buildExpr(part), kind: 'dyn', site: nextSite(ctx) });
    }
  } else {
    lit(node.raw);
  }
  const only = parts.length === 1 ? parts[0]! : null;
  return {
    dynamic: isDynamic,
    k: 'text',
    parts,
    twoWay: isInsideTextarea && only && only.kind === 'dyn' ? parseSignalText(only.expr.text) : null,
  };
}

/**
 * The end of a step dispatch, for a kind neither interpreter has a case for (2.4).
 *
 * The parameter is `never`: adding a step to the union stops both interpreters at their dispatch instead of
 * leaving a node of the page undrawn, which a build cannot notice and a reader can.
 */
export function unhandledStep(_step: never): never {
  throw new TypeError('the renderer has no case for this instruction');
}

/** The node's own characters, so a comment or a doctype reaches the output as written. */
function written(node: TemplateNode, ctx: BuildContext): string {
  return node.kind === 'text' ? node.raw : ctx.source.slice(node.start, node.end);
}

export { HYDRATION_ATTR };
