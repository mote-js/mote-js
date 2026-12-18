/**
 * The server interpreter: a render plan to markup.
 *
 * The plan of `instructions.ts` decides what a template means; this module says what it looks like. The
 * hydration grammar is declared with the plan and read back in `client.ts`, so the two files are one
 * contract:
 *
 * - `<!--mt {id}-->` in front of every text node a `{}` produced, so a binding finds its node without
 *   counting siblings;
 * - `<!--mb {id}-->` / `<!--/mb {id}-->` around every region the structure can change in — an `m-if`
 *   chain, an `m-for` list, one item of it — which is also what keeps a place for a branch that is false
 *   (2.7) and for an item the `m-if` filter dropped;
 * - `data-m-h="{id}"` on an element that still has something to bind: a dynamic attribute, an event, a
 *   two-way `value` (2.3), a `class` merged from two tags (2.8).
 *
 * An id is absolute — the instance path and the site number — so instances of one component and the items
 * of a list never claim the same anchor. A `{}` in an attribute is inlined with the value the state holds
 * now, and the same expression is what the client binds afterwards: one plan, two interpreters.
 */

import { asComponent, type Component, type ComponentDefinition, listDeclaredProps, type Members } from './component.js';
import { loopScope } from './eval.js';
import {
  buildPlan,
  type ComponentStep,
  type EachStep,
  type ElementStep,
  type EventSpec,
  type Frame,
  HYDRATION_ATTR,
  type IfStep,
  type Inherit,
  type OutletResolver,
  type SlotContent,
  type SlotStep,
  type Step,
  singleRootElement,
  type TextStep,
  unhandledStep,
} from './instructions.js';
import { buildChildPath, buildItemPath, buildSiteId, buildStateId, createInstance, type Instance } from './scope.js';
import {
  type AttrEntry,
  type AttrSource,
  carryTag,
  collectEntries,
  describeAttr,
  listValues,
  mergeClass,
  mergeClasses,
  needsBinding,
  pickClass,
  readItemKey,
  stringify,
  wrapperName,
} from './values.js';

import type { Snapshot, SnapshotEntry } from './serialize.js';

export type RenderOptions = {
  /** HTML comments in the output — kept in dev, dropped in a production bundle (2.12). */
  comments?: boolean;
  /** Hydration markers, on by default: without them `mount` has nothing to attach to (4). */
  hydrate?: boolean;
  /**
   * What to write into each `m-outlet` the walk reaches (2.13). The router of step 5 answers with the next
   * level of the matched chain; without a resolver an outlet stays empty.
   */
  outlet?: OutletResolver;
  /** Instance path of the root; a page render leaves it empty. */
  path?: string;
  /** Props for the root component (3). */
  props?: Members;
};

export type RenderResult = {
  readonly html: string;
  /** State the render read, as live values; `renderStateScript` is what turns them into JSON (4). */
  readonly snapshot: Snapshot;
};

type Server = {
  readonly comments: boolean;
  /** Outlets the walk is currently nested in, so the resolver knows which level it is answering for. */
  depth: number;
  readonly hydrate: boolean;
  /** Fills the layout's outlets, `null` when nobody asked for a route render (2.13). */
  readonly outlet: null | OutletResolver;
  /**
   * Are the nodes being written right now content a parser reads as characters? A comment inside a
   * `<textarea>` is text, so a marker there would reach the client as part of the value (2.4).
   */
  raw: boolean;
  readonly snapshot: SnapshotEntry[];
};

const ESCAPED = new Map([
  ["'", '&#39;'],
  ['"', '&quot;'],
  ['&', '&amp;'],
  ['<', '&lt;'],
  ['>', '&gt;'],
]);

/** The names of an instance the render read, in the order the template reached them (4). */
function collectSnapshot(snapshot: SnapshotEntry[], instance: Instance, isRoot: boolean): void {
  for (const name of instance.reads) {
    const field = instance.fields.get(name);
    if (!field) {
      continue;
    }
    snapshot.push({ id: buildStateId(instance.path, name), value: field.signal.peek() });
  }
  if (!isRoot) {
    return;
  }
  // A child's props come back from its parent's scope; only what the page was handed has nowhere to come from.
  for (const name of instance.propReads) {
    const source = instance.propSignals.get(name);
    if (!source) {
      continue;
    }
    snapshot.push({ id: buildStateId(instance.path, name), value: source.peek() });
  }
}

function escapeAttr(text: string): string {
  return text.replaceAll(/[&<>"']/g, (ch) => ESCAPED.get(ch) ?? ch);
}

function escapeText(text: string): string {
  return text.replaceAll(/[&<>]/g, (ch) => ESCAPED.get(ch) ?? ch);
}

/** Inline HTML handlers survive as written text on the tag; the framework's own forms do not (2.6). */
function nativeTexts(events: readonly EventSpec[]): string {
  let out = '';
  for (const event of events) {
    if (event.kind === 'native' && event.literal !== null) {
      out += ` on${event.name}="${escapeAttr(event.literal)}"`;
    }
  }
  return out;
}

/**
 * Renders a component to an HTML string (4).
 *
 * `mount` and `watch` do not run here: they belong to a document. The snapshot carries the state fields
 * the render actually read, plus the props the root was given, which is all the client needs to agree
 * with these bytes before its first update.
 */
export function renderToString(
  component: Component | ComponentDefinition,
  props?: Members,
  options: RenderOptions = {},
): RenderResult {
  const ctx: Server = {
    comments: options.comments ?? true,
    depth: 0,
    hydrate: options.hydrate ?? true,
    outlet: options.outlet ?? null,
    raw: false,
    snapshot: [],
  };
  const built = asComponent(component);
  const path = options.path ?? '';
  const instance = createInstance(built, { path, props: props ?? {} });
  const frame: Frame = { instance, path, scope: instance.scope, slots: null };
  const html = writeSteps(ctx, buildPlan(built).steps, frame, null, null);
  collectSnapshot(ctx.snapshot, instance, true);
  return { html, snapshot: ctx.snapshot };
}

/** A branch test is truthiness, not equality: `m-if="user"` is the documented case (2.7). */
function isTruthy(value: unknown): boolean {
  return Boolean(value);
}

function wrap(ctx: Server, id: string, inner: string): string {
  return ctx.hydrate ? `<!--mb ${id}-->${inner}<!--/mb ${id}-->` : inner;
}

function writeAttr(attr: { boolean: boolean; name: string; value: null | string }): string {
  if (attr.value === null) {
    return '';
  }
  // A boolean attribute is its own name: `disabled=""` and `disabled` say the same thing to HTML (2.2).
  if (attr.boolean && attr.value === '') {
    return ` ${attr.name}`;
  }
  return ` ${attr.name}="${escapeAttr(attr.value)}"`;
}

/**
 * The tag's attributes, in markup order.
 *
 * Nothing to bind means no marker: static markup stays as clean as it was written, and the client asks
 * the same question in `needsBinding` before it goes looking for a tag.
 */
function writeAttributes(entries: readonly AttrEntry[], mergedClassName: null | string): string {
  let out = '';
  let placed = false;
  for (const entry of entries) {
    if (entry.isEvent) {
      continue;
    }
    if (entry.isClass) {
      // The merged text replaces this entry's own value: the other tag's words belong in the same attribute.
      if (mergedClassName === null) {
        continue;
      }
      placed = true;
      out += ` ${entry.name}="${escapeAttr(mergedClassName)}"`;
      continue;
    }
    out += writeAttr(describeAttr(entry.name, entry.value, entry.boolean, !entry.dynamic));
  }
  if (!placed && mergedClassName !== null) {
    out += ` class="${escapeAttr(mergedClassName)}"`;
  }
  return out;
}

/**
 * A component tag: props in, slots across, the rest down to the child's root (2.9, 2.10).
 *
 * A name the child declares is a prop and reaches `state(props)`; `class` merges with the child's own
 * (2.8); anything else belongs on the child's single root element. With no single root, the same names
 * go on a wrapper, and `is` picks its tag (2.9). Which name is which is decided in `carryTag`, together
 * with the client pass, so the two cannot disagree about where an attribute landed.
 */
function writeComponent(ctx: Server, step: ComponentStep, frame: Frame): string {
  const path = buildChildPath(frame.path, step.site);
  const root = singleRootElement(step.component);
  const carried = carryTag(step, frame.scope, frame.path, listDeclaredProps(step.component), root);
  const instance = createInstance(step.component, { path, props: carried.split.props });
  frame.instance.children.add(instance);

  const slots: Record<string, SlotContent> = {};
  for (const [name, content] of Object.entries(step.slots)) {
    slots[name] = { path: frame.path, scope: frame.scope, steps: content };
  }
  const child: Frame = { instance, path, scope: instance.scope, slots };
  const inner = writeSteps(ctx, buildPlan(step.component).steps, child, root, carried.inherit);

  collectSnapshot(ctx.snapshot, instance, false);
  if (!carried.wrapper) {
    return inner;
  }
  // No single root to carry it: a wrapper of the tag's own, with the events on it (2.9).
  return writeWrapper(ctx, step, frame, carried, inner);
}

/** `m-for`: one keyed region per item, so an update moves nodes instead of rebuilding them (2.7). */
function writeEach(ctx: Server, step: EachStep, frame: Frame): string {
  const keys = new Set<string>();
  let inner = '';
  let position = 0;
  for (const value of listValues(step.source.run(frame.scope))) {
    const scope = loopScope(frame.scope, step.item, value, step.index, position) as Members;
    const path = buildItemPath(frame.path, step.site, readItemKey(step, scope, position, keys));
    inner += wrap(ctx, path, writeSteps(ctx, step.steps, { ...frame, path, scope }, null, null));
    position += 1;
  }
  return wrap(ctx, buildSiteId(frame.path, step.site), inner);
}

function writeElement(ctx: Server, step: ElementStep, frame: Frame, inherit: Inherit | null): string {
  const sources: AttrSource[] = [{ bind: step.bind, scope: frame.scope, specs: step.attrs }];
  if (inherit) {
    sources.push({ bind: inherit.bind, scope: inherit.scope, skip: inherit.skip, specs: inherit.attrs });
  }
  const entries = collectEntries(sources);
  const events = inherit ? [...step.events, ...inherit.events] : step.events;

  // `class` is the one name two tags both write (2.8): the element's own words first, then the parent's.
  const merged = mergeClasses(
    mergeClass(pickClass(step.attrs), step.bind, frame.scope),
    inherit ? mergeClass(inherit.class, inherit.bind, inherit.scope) : null,
  );

  const marker =
    ctx.hydrate && needsBinding(entries, events, step, inherit)
      ? ` ${HYDRATION_ATTR}="${buildSiteId(frame.path, step.site)}"`
      : '';
  const attrs = writeAttributes(entries, merged) + nativeTexts(events);
  // No anchors inside a `<textarea>` or a `<script>`: a parser reads their content as characters (2.4).
  const outer = ctx.raw;
  ctx.raw = step.rawContent;
  let inner: string;
  if (step.voidElement) {
    inner = '';
  } else if (step.outlet) {
    inner = writeOutlet(ctx, step, frame);
  } else {
    inner = writeSteps(ctx, step.children, frame, null, null);
  }
  ctx.raw = outer;
  if (step.voidElement) {
    return `<${step.tag}${marker}${attrs}>`;
  }
  return `<${step.tag}${marker}${attrs}>${inner}</${step.tag}>`;
}

/** One branch of an `m-if` chain wins; the pair stays even when none of them does (2.7). */
function writeIf(ctx: Server, step: IfStep, frame: Frame): string {
  let inner = '';
  for (const branch of step.branches) {
    if (branch.test && !isTruthy(branch.test.run(frame.scope))) {
      continue;
    }
    inner = writeSteps(ctx, branch.steps, frame, null, null);
    break;
  }
  return wrap(ctx, buildSiteId(frame.path, step.site), inner);
}

/**
 * The page a layout hands to the router (2.13, 5).
 *
 * The outlet child is an instance in its own right, rooted at the outlet element's id rather than at a site
 * of a parent template. That is what makes the client's work possible: it finds the same element by the same
 * id and mounts the same component with the same path, so every marker below lines up without either side
 * telling the other where the hole is.
 */
function writeOutlet(ctx: Server, step: ElementStep, frame: Frame): string {
  const path = buildSiteId(frame.path, step.site);
  const content = ctx.outlet ? ctx.outlet({ depth: ctx.depth, id: path, path: frame.path, site: step.site }) : null;
  if (!content) {
    return '';
  }
  const built = asComponent(content.component);
  const instance = createInstance(built, { path, props: content.props ?? {} });
  frame.instance.children.add(instance);
  const child: Frame = { instance, path, scope: instance.scope, slots: null };
  ctx.depth += 1;
  const inner = writeSteps(ctx, buildPlan(built).steps, child, null, null);
  ctx.depth -= 1;
  // Its props arrive from the route table and from nowhere else, so they belong in the snapshot the way a
  // page root's do (4): the client is handed the same props, but only after it restored the state fields.
  collectSnapshot(ctx.snapshot, instance, true);
  return inner;
}

function writeSlot(ctx: Server, step: SlotStep, frame: Frame): string {
  const content = frame.slots?.[step.name];
  if (!content) {
    return writeSteps(ctx, step.fallback, frame, null, null);
  }
  // Slot content is the parent's: its expressions read the parent's scope (2.10).
  const owner: Frame = { instance: frame.instance, path: content.path, scope: content.scope, slots: null };
  return writeSteps(ctx, content.steps, owner, null, null);
}

function writeStep(ctx: Server, step: Step, frame: Frame): string {
  switch (step.k) {
    case 'comp':
      return writeComponent(ctx, step, frame);
    case 'each':
      return writeEach(ctx, step, frame);
    case 'el':
      return writeElement(ctx, step, frame, null);
    case 'if':
      return writeIf(ctx, step, frame);
    case 'raw':
      return step.kind === 'comment' && !ctx.comments ? '' : step.html;
    case 'slot':
      return writeSlot(ctx, step, frame);
    case 'text':
      return writeText(ctx, step, frame);
  }
  return unhandledStep(step);
}

/** The `root` step of a component receives what its tag carried; every other step renders on its own. */
function writeSteps(
  ctx: Server,
  steps: readonly Step[],
  frame: Frame,
  root: ElementStep | null,
  inherit: Inherit | null,
): string {
  let out = '';
  for (const step of steps) {
    out += step === root && inherit ? writeElement(ctx, step, frame, inherit) : writeStep(ctx, step, frame);
  }
  return out;
}

function writeText(ctx: Server, step: TextStep, frame: Frame): string {
  let out = '';
  for (const part of step.parts) {
    if (part.kind === 'lit') {
      out += escapeText(part.text);
      continue;
    }
    const value = escapeText(stringify(part.expr.run(frame.scope)));
    out += ctx.hydrate && !ctx.raw ? `<!--mt ${buildSiteId(frame.path, part.site)}-->${value}` : value;
  }
  return out;
}

function writeWrapper(
  ctx: Server,
  step: ComponentStep,
  frame: Frame,
  carried: ReturnType<typeof carryTag>,
  inner: string,
): string {
  const { split } = carried;
  const tag = wrapperName(step, split, frame.scope);
  const taken = new Set<string>([...carried.skip, ...split.attrs.map((entry) => entry.name.toLowerCase())]);
  const entries = [
    ...split.attrs,
    ...collectEntries([{ bind: step.bind, scope: frame.scope, skip: taken, specs: [] }]),
  ];
  const merged = mergeClass(step.classAttr, step.bind, frame.scope);
  const marker = ctx.hydrate ? ` ${HYDRATION_ATTR}="${buildSiteId(frame.path, step.site)}"` : '';
  return `<${tag}${marker}${writeAttributes(entries, merged)}${nativeTexts(step.events)}>${inner}</${tag}>`;
}
