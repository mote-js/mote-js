/**
 * The client interpreter: markup the server wrote, made live.
 *
 * `mount` walks the plan `renderToString` already walked and creates no node while it does. A text binding
 * takes the text node behind its `<!--mt-->` marker, a tag's attributes take the element carrying
 * `data-m-h`, an `m-if` chain or an `m-for` list takes the region between a pair of `<!--mb-->` comments.
 * That is the criterion of step 4 — the first paint is the server's, the first update the client's — and it
 * holds because both passes read one plan and one set of value rules (`values.ts`).
 *
 * Once bound, the document has to survive updates, and an update can need nodes the server never drew: an
 * `m-if` branch that turns true, an item appended to a list, a component under a key that did not exist.
 * Those come from the create path of the same interpreter, which writes the very markers the attach path
 * reads, so a region the client built is bindable by the next update in exactly the same way.
 *
 * Reactivity is one effect per binding rather than one per render: a `{}` in text, a tag's attribute set, a
 * list. They are created inside the instance's scope, so `instance.dispose()` stops a component together
 * with everything it mounted; nodes that leave the document take their listeners with them.
 *
 * Two things are read once, at attach, and never re-evaluated: the wrapper tag `is` (2.9) and which slot
 * bodies a component was given (2.10). Both change the shape of the document instead of a value inside it,
 * and a template that switches them at runtime is asking for a remount, which `m-key` (2.7) expresses.
 */

import { MoteError } from '../err-code/index.js';
import { batch, createScope, effect, type Scope, type Signal, signal, untrack } from '../signals/index.js';
import {
  asComponent,
  type Component,
  type ComponentDefinition,
  camelName,
  listDeclaredProps,
  type Members,
} from './component.js';
import { liveLoopScope, loopScope } from './eval.js';
import {
  type Branch,
  buildPlan,
  type ComponentStep,
  type EachStep,
  type ElementStep,
  type EventSpec,
  type Frame,
  HYDRATION_ATTR,
  type IfStep,
  type Inherit,
  type LinkHandler,
  type OutletContent,
  type OutletResolver,
  type RawStep,
  type SlotContent,
  type SlotStep,
  type Step,
  singleRootElement,
  type TextStep,
  unhandledStep,
} from './instructions.js';
import { buildChildPath, buildItemPath, buildSiteId, buildStateId, createInstance, type Instance } from './scope.js';
import { decodeSnapshot, type Snapshot, STATE_ELEMENT_ID } from './serialize.js';
import {
  type AttrEntry,
  type AttrSource,
  boundEvents,
  type Carried,
  carryTag,
  collectEntries,
  contentModel,
  describeAttr,
  isContentDynamic,
  listValues,
  mergeClass,
  mergeClasses,
  mustBind,
  PROPERTY_NAMES,
  pickClass,
  type ResolvedAttr,
  readItemKey,
  readPath,
  splitTag,
  stringify,
  wrapperName,
  writeBack,
  writeBackEvent,
  writePath,
} from './values.js';

/** Every anchor the markup carries, indexed once so a lookup does not depend on sibling positions. */
type Anchors = {
  readonly areas: Map<string, Area>;
  readonly els: Map<string, Element>;
  readonly texts: Map<string, Comment>;
};

/** A region the server marked, or one the client is about to build: the pair of comments that owns it. */
type Area = {
  readonly close: Comment;
  readonly open: Comment;
};

/** `value`/`checked`/`selected` are DOM state; the cast is the one place that says so (2.3). */
type Control = {
  checked: boolean;
  selected: boolean;
  value: string;
};

/**
 * The half of an `m-for` region that never changes while its source does: the step, the nodes it owns, and
 * whether the server already drew them (2.7).
 */
type EachRegion = {
  readonly area: Area;
  readonly frame: Frame;
  readonly host: Host;
  readonly shouldAttach: boolean;
  readonly step: EachStep;
};

/** What the interpreter needs while it walks: the document, the anchors, the server's values. */
type Host = {
  readonly anchors: Anchors;
  /**
   * Outlets the walk is nested in, counted the same way the server counts them (5). One resolver answers for
   * a whole layout chain, so the depth is the only thing telling it which level is being asked about.
   */
  depth: number;
  readonly doc: Document;
  readonly hydrate: boolean;
  /** The handler an `m-link` click reaches, `null` leaves the attribute inert (2.13). */
  readonly link: LinkHandler | null;
  /** Fills the layout holes, `null` when this component has no router above it (2.13). */
  readonly outlet: null | OutletResolver;
  /** Snapshot values by state id, so an instance created later still gets the data the server had (4). */
  readonly seeds: Map<string, unknown>;
};

/** One item of an `m-for`: its region, the owner of its bindings, and the loop variables it reads (2.7). */
type Item = {
  readonly area: Area;
  readonly position: Signal<number>;
  readonly scope: Scope;
  readonly value: Signal<unknown>;
};

/** Options of `mount`. */
export type MountOptions = {
  /**
   * Attach to markup that is already in the target. The default is yes whenever the target has children,
   * which is the difference between hydrating a server render and doing a plain client render.
   */
  hydrate?: boolean;
  /**
   * What an `<a m-link>` click does (2.13). The renderer owns the flag and nothing else: no handler, no
   * navigation, and the link stays a plain one the browser follows.
   */
  link?: LinkHandler;
  /** Fills every `m-outlet` the walk reaches, the same resolver `renderToString` was given (2.13, 5). */
  outlet?: OutletResolver;
  /** Instance path the markup was rendered with; two components mounted in one document need distinct ones. */
  path?: string;
  /** Props for the root component (3); the third argument of `mount` wins when both are given. */
  props?: Members;
  /** Snapshot entries, the JSON text of the `__state__` element, or `false` to start from scratch (4). */
  state?: false | Snapshot | string;
};

const BLOCK_END = /^\/mb (\S+)$/;
const BLOCK_MARK = /^mb (\S+)$/;

const NONE: readonly Node[] = [];

/** The two names a text marker and a block marker are written under. */
const TEXT_MARK = /^mt (\S+)$/;

/** One key the source grew by: its signals, its scope, and the nodes under it (2.7). */
function addItem(region: EachRegion, key: string, value: unknown, index: number): Item {
  const { area, frame, host, shouldAttach, step } = region;
  const current = signal(value);
  const position = signal(index);
  const path = buildItemPath(frame.path, step.site, key);
  const built = shouldAttach ? { area: existingArea(host, path), nodes: NONE } : makeArea(host, path);
  const scope = createScope();
  const item: Item = { area: built.area, position, scope, value: current };
  // The loop variables are read, not captured, so an item that moves to a new index re-renders the parts
  // that mention it without losing the ones that do not (2.7).
  const itemFrame: Frame = {
    ...frame,
    path,
    scope: liveLoopScope(
      frame.scope,
      step.item,
      step.index,
      () => current.get(),
      () => position.get(),
    ) as Members,
  };
  scope.run(() => {
    if (shouldAttach) {
      bindSteps(host, step.steps, itemFrame, null, null);
      return;
    }
    insertArea(built.area, createSteps(host, step.steps, itemFrame, null, null));
    insertArea(area, built.nodes);
  });
  return item;
}

/**
 * Make the tag say what the entries say, touching only what changed.
 *
 * The comparison against `applied` is what keeps a signal update from rewriting the document: a name whose
 * text is the same is left alone, and with it the caret in a focused field and the scroll of a container.
 * Nothing has been written on the first pass, so the markup itself is asked — a node the server already
 * spelled right is not rewritten by the attach (4).
 *
 * The spelling of the name is kept as the template wrote it, because `viewBox` is an SVG attribute and SVG
 * is the one place where the case of a name is its identity (2.2).
 */
function applyAttrs(
  el: Element,
  entries: readonly AttrEntry[],
  merged: null | string,
  applied: Map<string, null | string>,
): void {
  const next = new Map<string, { name: string; text: null | string }>();
  let hasClassEntry = false;
  for (const entry of entries) {
    const lower = entry.name.toLowerCase();
    if (entry.isEvent) {
      continue;
    }
    const attr = describeAttr(entry.name, entry.value, entry.boolean, !entry.dynamic);
    if (entry.isClass) {
      // The merged text takes the slot the written `class` holds, so the client's attribute order is the
      // one the server emitted (2.8).
      hasClassEntry = true;
      next.set(lower, { name: entry.name, text: merged });
      continue;
    }
    if (PROPERTY_NAMES.has(lower)) {
      applyControl(el, lower, entry, attr);
      continue;
    }
    next.set(lower, { name: entry.name, text: attr.value });
  }
  if (!hasClassEntry && merged !== null) {
    next.set('class', { name: 'class', text: merged });
  }

  for (const [lower, attr] of next) {
    const isApplied = applied.has(lower);
    if (isApplied && applied.get(lower) === attr.text) {
      continue;
    }
    applied.set(lower, attr.text);
    if (!isApplied && isShowingText(el, attr.name, attr.text)) {
      continue;
    }
    if (attr.text === null) {
      el.removeAttribute(attr.name);
    } else {
      el.setAttribute(attr.name, attr.text);
    }
  }
  // A map iterator survives removing the entry it just returned, so the keys can be walked as they are (2.3).
  for (const lower of applied.keys()) {
    if (next.has(lower)) {
      continue;
    }
    applied.delete(lower);
    el.removeAttribute(lower);
  }
}

/** `value`/`checked`/`selected` go to the property, because the attribute is only the starting value (2.3). */
function applyControl(el: Element, name: string, entry: AttrEntry, attr: ResolvedAttr): void {
  const control = asControl(el);
  if (name === 'value') {
    const text = attr.value ?? '';
    if (control.value !== text) {
      control.value = text;
    }
    if (attr.value === null) {
      el.removeAttribute('value');
    } else if (el.getAttribute('value') !== text) {
      el.setAttribute('value', text);
    }
    return;
  }
  const isOn = Boolean(entry.value);
  if (name === 'checked') {
    control.checked = isOn;
  } else {
    control.selected = isOn;
  }
  if (isOn) {
    el.setAttribute(name, '');
  } else {
    el.removeAttribute(name);
  }
}

function asControl(node: Node): Control {
  return node as unknown as Control;
}

/** One branch of an `m-if` chain is live; the pair of comments is the place the next branch goes (2.7). */
function bindBlock(host: Host, step: IfStep, frame: Frame): void {
  const id = buildSiteId(frame.path, step.site);
  const area = host.anchors.areas.get(id) ?? mismatch(`the region "${id}"`);
  let current = pickBranch(step, frame);
  let owner = createScope();
  owner.run(() => {
    bindSteps(host, current?.steps ?? [], frame, null, null);
  });
  effect(() => {
    const branch = pickBranch(step, frame);
    if (branch === current) {
      return;
    }
    current = branch;
    owner.dispose();
    clearArea(area);
    owner = createScope();
    owner.run(() => {
      insertArea(area, createSteps(host, branch?.steps ?? [], frame, null, null));
    });
  });
}

function bindComponent(host: Host, step: ComponentStep, frame: Frame): void {
  const { carried, child, instance, root } = openComponent(host, step, frame, listDeclaredProps(step.component));
  if (carried.wrapper) {
    // 2.9: the wrapper is the parent's node, and the parent's id marks it.
    const id = buildSiteId(frame.path, step.site);
    const el = host.anchors.els.get(id) ?? mismatch(`the wrapper "${id}"`);
    bindTag(el, frame, wrapperRead(step, listDeclaredProps(step.component), frame), step.events);
    writeNative(el, step.events);
  }
  instance.owner.run(() => {
    bindSteps(host, buildPlan(step.component).steps, child, root, carried.inherit);
    startInstance(instance);
  });
}

/** The element a step binds to, when the step has anything left to bind at all. */
function bindElement(host: Host, step: ElementStep, frame: Frame, inherit: Inherit | null): void {
  const read = elementRead(step, frame, inherit);
  const own = inherit ? [...step.events, ...inherit.events] : step.events;
  const id = buildSiteId(frame.path, step.site);
  const el = mustBind(read().entries, own, step, inherit)
    ? (host.anchors.els.get(id) ?? mismatch(`the tag "${id}"`))
    : null;
  if (el) {
    bindTag(el, frame, read, own);
  }
  if (step.voidElement || step.rawText) {
    return;
  }
  if (el && step.link) {
    wireLink(host, el);
  }
  if (step.outlet) {
    if (el) {
      bindOutlet(host, step, frame, el);
    }
    return;
  }
  // Content a parser reads as characters carries no marker: the element underneath it is the anchor (2.4).
  if (step.rawContent) {
    if (el && isContentDynamic(step)) {
      wireContent(host, el, step, frame);
    }
    return;
  }
  bindSteps(host, step.children, frame, null, null);
}

/** An `m-for` region: items mapped by key, moved rather than rebuilt when the order changes (2.7). */
function bindList(host: Host, step: EachStep, frame: Frame): void {
  const id = buildSiteId(frame.path, step.site);
  const area = host.anchors.areas.get(id) ?? mismatch(`the list region "${id}"`);
  const list: EachRegion = { area, frame, host, shouldAttach: true, step };
  const live = new Map<string, Item>();
  syncItems(list, live);
  effect(() => {
    syncItems({ ...list, shouldAttach: false }, live);
  });
}

/**
 * The layout's hole, holding the markup the server drew into it (2.13).
 *
 * The same anchor index works for the child, because `indexAnchors` walked the whole subtree including this
 * element's children, and the child's markers were written under the path `resolveOutletChild` derives again here.
 * An outlet the server left empty is the other case — a route with nothing to render — and its nodes then
 * come from the create path, markers included, so the next update finds them the way it finds any region.
 */
function bindOutlet(host: Host, step: ElementStep, frame: Frame, el: Element): void {
  const opened = resolveOutletChild(host, step, frame);
  if (!opened) {
    return;
  }
  const { steps } = buildPlan(opened.component);
  host.depth += 1;
  try {
    opened.instance.owner.run(() => {
      if (el.firstChild === null) {
        for (const node of createSteps(host, steps, opened.child, null, null)) {
          el.appendChild(node);
        }
      } else {
        bindSteps(host, steps, opened.child, null, null);
      }
      startInstance(opened.instance);
    });
  } finally {
    host.depth -= 1;
  }
  opened.content.onMount?.(opened.instance, el);
}

/** Slot content is the parent's: read in the parent's scope, anchored on the parent's path (2.10). */
function bindSlot(host: Host, step: SlotStep, frame: Frame): void {
  const content = frame.slots?.[step.name];
  if (!content) {
    bindSteps(host, step.fallback, frame, null, null);
    return;
  }
  const owner: Frame = { instance: frame.instance, path: content.path, scope: content.scope, slots: null };
  bindSteps(host, content.steps, owner, null, null);
}

function bindStep(host: Host, step: Step, frame: Frame): void {
  switch (step.k) {
    case 'comp':
      bindComponent(host, step, frame);
      return;
    case 'each':
      bindList(host, step, frame);
      return;
    case 'el':
      bindElement(host, step, frame, null);
      return;
    case 'if':
      bindBlock(host, step, frame);
      return;
    // Raw markup is already in the document, comments and all: there is nothing to attach to (2.12).
    case 'raw':
      return;
    case 'text':
      bindText(host, step, frame);
      return;
    case 'slot':
      bindSlot(host, step, frame);
  }
}

// --- attach: the plan onto the nodes that already exist -------------------------------------------

/** Bind every step of a region; `root` is the child step that carries what its tag handed down (2.9). */
function bindSteps(
  host: Host,
  steps: readonly Step[],
  frame: Frame,
  root: ElementStep | null,
  inherit: Inherit | null,
): void {
  for (const step of steps) {
    if (step === root && inherit) {
      bindElement(host, step, frame, inherit);
    } else {
      bindStep(host, step, frame);
    }
  }
}

/** Attributes, listeners and the two-way write-back of one tag, from one effect (2.2, 2.3, 2.5, 2.6). */
function bindTag(
  el: Element,
  frame: Frame,
  read: () => { class: null | string; entries: AttrEntry[] },
  own: readonly EventSpec[],
): void {
  const applied = new Map<string, null | string>();
  const wired = new Set<string>();
  const models = new Set<string>();
  let specs: readonly EventSpec[] = own;
  effect(() => {
    const state = read();
    specs = boundEvents(state.entries, own);
    applyAttrs(el, state.entries, state.class, applied);
    for (const spec of specs) {
      if (wired.has(spec.name)) {
        continue;
      }
      wired.add(spec.name);
      el.addEventListener(spec.name, (event) => {
        dispatch(specs, spec.name, event, frame);
      });
    }
    for (const entry of state.entries) {
      const name = entry.name.toLowerCase();
      const write = writeBack(entry);
      if (!write || models.has(name)) {
        continue;
      }
      models.add(name);
      el.addEventListener(writeBackEvent(name), () => {
        batch(() => {
          write(readControl(el, name));
        });
      });
    }
  });
}

/**
 * The text nodes a `{}` produced.
 *
 * The parser glues a bound value to the literals written after it, so `Привет, {name}!` is two text nodes
 * and the second one is `{name}` plus `!`. A binding therefore writes the value and its tail together, or
 * it eats the author's punctuation on the first update.
 */
function bindText(host: Host, step: TextStep, frame: Frame): void {
  for (let i = 0; i < step.parts.length; i += 1) {
    const part = step.parts[i]!;
    if (part.kind !== 'dyn') {
      continue;
    }
    const id = buildSiteId(frame.path, part.site);
    const marker = host.anchors.texts.get(id) ?? mismatch(`the text anchor "${id}"`);
    const node = textNode(host, marker);
    const tail = literalTail(step, i);
    bindValue(node, () => stringify(part.expr.run(frame.scope)) + tail);
  }
}

function bindValue(node: Text, read: () => string): void {
  effect(() => {
    const text = read();
    if (node.data !== text) {
      node.data = text;
    }
  });
}

function call(handler: unknown, event: Event): void {
  if (typeof handler === 'function') {
    (handler as (event: unknown) => unknown)(event);
  }
}

function clearArea(area: Area): void {
  const parent = readAreaParent(area);
  let node = area.open.nextSibling;
  while (node && node !== area.close) {
    const next = node.nextSibling;
    parent.removeChild(node);
    node = next;
  }
}

function clearChildren(node: Node): void {
  while (node.firstChild) {
    node.removeChild(node.firstChild);
  }
}

/** The snapshot the page came with, as a lookup table (4). */
function collectSeeds(options: MountOptions, doc: Document): Map<string, unknown> {
  const out = new Map<string, unknown>();
  if (options.state === false) {
    return out;
  }
  const source = options.state ?? readStateElement(doc) ?? '[]';
  for (const entry of typeof source === 'string' ? decodeSnapshot(source) : source) {
    out.set(entry.id, entry.value);
  }
  return out;
}

function createBlock(host: Host, step: IfStep, frame: Frame): Node[] {
  const region = makeArea(host, buildSiteId(frame.path, step.site));
  let current = pickBranch(step, frame);
  let owner = createScope();
  owner.run(() => {
    insertArea(region.area, current ? createSteps(host, current.steps, frame, null, null) : NONE);
  });
  effect(() => {
    const branch = pickBranch(step, frame);
    if (branch === current) {
      return;
    }
    current = branch;
    owner.dispose();
    clearArea(region.area);
    owner = createScope();
    owner.run(() => {
      insertArea(region.area, branch ? createSteps(host, branch.steps, frame, null, null) : NONE);
    });
  });
  return region.nodes;
}

function createComponent(host: Host, step: ComponentStep, frame: Frame): Node[] {
  const declared = listDeclaredProps(step.component);
  const { carried, child, instance, root } = openComponent(host, step, frame, declared);
  if (!carried.wrapper) {
    const nodes = createSteps(host, buildPlan(step.component).steps, child, root, carried.inherit);
    instance.owner.run(() => {
      startInstance(instance);
    });
    return nodes;
  }
  // 2.9: several roots and names to carry, so the wrapper is the element that holds them.
  const el = host.doc.createElement(wrapperName(step, carried.split, frame.scope));
  el.setAttribute(HYDRATION_ATTR, buildSiteId(frame.path, step.site));
  for (const node of createSteps(host, buildPlan(step.component).steps, child, null, null)) {
    el.appendChild(node);
  }
  bindTag(el, frame, wrapperRead(step, declared, frame), step.events);
  writeNative(el, step.events);
  instance.owner.run(() => {
    startInstance(instance);
  });
  return [el];
}

function createElement(host: Host, step: ElementStep, frame: Frame, inherit: Inherit | null): Node[] {
  const el = host.doc.createElement(step.tag);
  const own = inherit ? [...step.events, ...inherit.events] : step.events;
  const read = elementRead(step, frame, inherit);
  if (mustBind(read().entries, own, step, inherit)) {
    el.setAttribute(HYDRATION_ATTR, buildSiteId(frame.path, step.site));
  }
  writeNative(el, own);
  bindTag(el, frame, read, own);
  if (step.link) {
    wireLink(host, el);
  }
  if (step.voidElement) {
    return [el];
  }
  if (step.outlet) {
    for (const node of createOutlet(host, step, frame, el)) {
      el.appendChild(node);
    }
    return [el];
  }
  // The same rule as on attach: raw content is written from the element, which is where its anchor is (2.4).
  if (step.rawContent) {
    if (isContentDynamic(step)) {
      wireContent(host, el, step, frame);
    } else {
      for (const node of createSteps(host, step.children, frame, null, null)) {
        el.appendChild(node);
      }
    }
    return [el];
  }
  for (const node of createSteps(host, step.children, frame, null, null)) {
    el.appendChild(node);
  }
  return [el];
}

function createList(host: Host, step: EachStep, frame: Frame): Node[] {
  const region = makeArea(host, buildSiteId(frame.path, step.site));
  const list: EachRegion = { area: region.area, frame, host, shouldAttach: false, step };
  const live = new Map<string, Item>();
  syncItems(list, live);
  effect(() => {
    syncItems(list, live);
  });
  return region.nodes;
}

/** An outlet below a node the client is building: no markup to attach to, so the create path fills it (2.13). */
function createOutlet(host: Host, step: ElementStep, frame: Frame, el: Element): Node[] {
  const opened = resolveOutletChild(host, step, frame);
  if (!opened) {
    return [];
  }
  const { steps } = buildPlan(opened.component);
  host.depth += 1;
  let nodes: Node[];
  try {
    nodes = opened.instance.owner.run(() => createSteps(host, steps, opened.child, null, null));
  } finally {
    host.depth -= 1;
  }
  opened.instance.owner.run(() => {
    startInstance(opened.instance);
  });
  opened.content.onMount?.(opened.instance, el);
  return nodes;
}

function createSlot(host: Host, step: SlotStep, frame: Frame): Node[] {
  const content = frame.slots?.[step.name];
  if (!content) {
    return createSteps(host, step.fallback, frame, null, null);
  }
  const owner: Frame = { instance: frame.instance, path: content.path, scope: content.scope, slots: null };
  return createSteps(host, content.steps, owner, null, null);
}

function createStep(host: Host, step: Step, frame: Frame): Node[] {
  switch (step.k) {
    case 'comp':
      return createComponent(host, step, frame);
    case 'each':
      return createList(host, step, frame);
    case 'el':
      return createElement(host, step, frame, null);
    case 'if':
      return createBlock(host, step, frame);
    case 'raw':
      return drawRawNodes(host, step);
    case 'slot':
      return createSlot(host, step, frame);
    case 'text':
      return createText(host, step, frame);
  }
  return unhandledStep(step);
}

// --- create: the nodes for content the server never drew -------------------------------------------

/** Builds a region of the plan from scratch, markers included, so an update finds it the same way (4). */
function createSteps(
  host: Host,
  steps: readonly Step[],
  frame: Frame,
  root: ElementStep | null,
  inherit: Inherit | null,
): Node[] {
  const out: Node[] = [];
  for (const step of steps) {
    if (step === root && inherit) {
      out.push(...createElement(host, step, frame, inherit));
    } else {
      out.push(...createStep(host, step, frame));
    }
  }
  return out;
}

function createText(host: Host, step: TextStep, frame: Frame): Node[] {
  const out: Node[] = [];
  for (let i = 0; i < step.parts.length; i += 1) {
    const part = step.parts[i]!;
    if (part.kind === 'lit') {
      out.push(host.doc.createTextNode(part.text));
      continue;
    }
    const marker = host.doc.createComment(`mt ${buildSiteId(frame.path, part.site)}`);
    const node = host.doc.createTextNode('');
    const tail = literalTail(step, i);
    out.push(marker, node);
    bindValue(node, () => stringify(part.expr.run(frame.scope)) + tail);
    // The literals after a value belong to its node, exactly as they do after an HTML parser has read the
    // server's markup: one text node, one binding.
    while (i + 1 < step.parts.length && step.parts[i + 1]!.kind === 'lit') {
      i += 1;
    }
  }
  return out;
}

/** One listener per event name; every handler the tag carries runs, in the order it was written (2.6). */
function dispatch(specs: readonly EventSpec[], name: string, event: Event, frame: Frame): void {
  const hits = specs.filter((spec) => spec.name === name);
  if (hits.length === 0) {
    return;
  }
  batch(() => {
    for (const spec of hits) {
      runEvent(spec, frame, event);
    }
  });
}

/** Markup the plan carries as text: a comment, a declaration, the body of a `<script>`. */
function drawRawNodes(host: Host, step: RawStep): Node[] {
  if (step.kind === 'comment') {
    return [host.doc.createComment(step.html.replaceAll(/^<!--|-->$/g, ''))];
  }
  if (step.kind === 'declaration') {
    return [];
  }
  return [host.doc.createTextNode(step.html)];
}

/**
 * The names one tag carries, read again on every update (2.5, 2.8, 2.9).
 *
 * The same `collectEntries` call the server made once, in the same source order: written attributes first,
 * then what the parent dropped onto this root, so an explicit attribute wins over an `m-bind` key and the
 * child's own words win over the parent's.
 */
function elementRead(
  step: ElementStep,
  frame: Frame,
  inherit: Inherit | null,
): () => { class: null | string; entries: AttrEntry[] } {
  const sources: AttrSource[] = [{ bind: step.bind, scope: frame.scope, specs: step.attrs }];
  if (inherit) {
    sources.push({ bind: inherit.bind, scope: inherit.scope, skip: inherit.skip, specs: inherit.attrs });
  }
  return () => ({
    class: mergeClasses(
      mergeClass(pickClass(step.attrs), step.bind, frame.scope),
      inherit ? mergeClass(inherit.class, inherit.bind, inherit.scope) : null,
    ),
    entries: collectEntries(sources),
  });
}

/** A region the server drew, found by its id (2.7). */
function existingArea(host: Host, id: string): Area {
  return host.anchors.areas.get(id) ?? mismatch(`the region "${id}"`);
}

function extractText(step: ElementStep, frame: Frame): string {
  let out = '';
  for (const child of step.children) {
    if (child.k === 'text') {
      for (const part of child.parts) {
        out += part.kind === 'lit' ? part.text : stringify(part.expr.run(frame.scope));
      }
      continue;
    }
    if (child.k === 'raw') {
      out += child.html;
    }
  }
  return out;
}

/**
 * Every anchor in the subtree, collected in one pass.
 *
 * Position is never trusted: an HTML parser re-normalises what the server wrote — it implies a `tbody`, it
 * drops a `<caption>` from a table it does not belong to — and a walk that counted siblings would be
 * reading a different tree than the one that was written. Comment order inside one parent is stable, which
 * is what makes the stack below pair a block with its own end.
 */
function indexAnchors(root: Node, anchors: Anchors): void {
  const stack: Array<{ id: string; open: Comment }> = [];
  const walk = (node: Node): void => {
    for (let cur = node.firstChild; cur; cur = cur.nextSibling) {
      if (cur.nodeType === 8) {
        const data = (cur as Comment).data.trim();
        const end = BLOCK_END.exec(data);
        if (end) {
          const id = end[1]!;
          for (let i = stack.length - 1; i >= 0; i -= 1) {
            if (stack[i]!.id !== id) {
              continue;
            }
            anchors.areas.set(id, { close: cur as Comment, open: stack[i]!.open });
            stack.length = i;
            break;
          }
          continue;
        }
        const start = BLOCK_MARK.exec(data);
        if (start) {
          stack.push({ id: start[1]!, open: cur as Comment });
          continue;
        }
        const text = TEXT_MARK.exec(data);
        if (text && !anchors.texts.has(text[1]!)) {
          anchors.texts.set(text[1]!, cur as Comment);
        }
        continue;
      }
      if (cur.nodeType === 1) {
        const el = cur as Element;
        const id = el.getAttribute(HYDRATION_ATTR);
        if (id !== null && !anchors.els.has(id)) {
          anchors.els.set(id, el);
        }
      }
      walk(cur);
    }
  };
  walk(root);
}

function insertArea(area: Area, nodes: readonly Node[]): void {
  const parent = readAreaParent(area);
  for (const node of nodes) {
    parent.insertBefore(node, area.close);
  }
}

/** Does the tag already carry this text, so that writing it again would be a change to nothing? */
function isShowingText(el: Element, name: string, text: null | string): boolean {
  const current = el.getAttribute(name);
  return text === null ? current === null : current === text;
}

/**
 * The literal text glued to a bound value by the parser.
 *
 * `{a}!` is one text node holding the value and the `!`; a binding that writes only the value deletes the
 * author's punctuation on its first run.
 */
function literalTail(step: TextStep, from: number): string {
  let out = '';
  for (let i = from + 1; i < step.parts.length; i += 1) {
    const part = step.parts[i]!;
    if (part.kind !== 'lit') {
      break;
    }
    out += part.text;
  }
  return out;
}

/** A region the client built: the pair lives in a fragment until the caller appends it. */
function makeArea(host: Host, id: string): { area: Area; nodes: Node[] } {
  const frag = host.doc.createDocumentFragment();
  const open = host.doc.createComment(`mb ${id}`);
  const close = host.doc.createComment(`/mb ${id}`);
  frag.appendChild(open);
  frag.appendChild(close);
  return { area: { close, open }, nodes: [frag] };
}

/** Markup that should have been there and is not: the state the client holds did not draw these bytes. */
function mismatch(detail: string): never {
  throw new MoteError('E_HYDRATION_MISMATCH', { detail: `${detail} is not in the document being mounted` });
}

/**
 * Brings a component to life inside a target that already holds its server markup (4).
 *
 * The nodes stay where the server put them: `mount` finds each one by its anchor and attaches bindings to
 * it. `state` seeds the signals the render read — from the entries `renderToString` returned, from the
 * `__state__` element of the page, or from nothing — and without it the first client read of a field would
 * disagree with the bytes on the screen.
 *
 * Returns the instance, which is the handle to stop everything: `instance.dispose()`.
 */
export function mount(
  target: DocumentFragment | Element | null | undefined,
  component: Component | ComponentDefinition,
  props?: Members,
  options: MountOptions = {},
): Instance {
  if (!target || typeof (target as Element).appendChild !== 'function') {
    throw new MoteError('E_MOUNT_TARGET', { detail: 'an element, a shadow root or a fragment is needed' });
  }
  const built = asComponent(component);
  const doc = target.ownerDocument;
  const path = options.path ?? '';
  const instance = createInstance(built, { path, props: props ?? options.props ?? {} });
  const shouldHydrate = options.hydrate ?? target.firstChild !== null;
  const anchors: Anchors = { areas: new Map(), els: new Map(), texts: new Map() };
  if (shouldHydrate) {
    indexAnchors(target, anchors);
  }
  const host: Host = {
    anchors,
    depth: 0,
    doc,
    hydrate: shouldHydrate,
    link: options.link ?? null,
    outlet: options.outlet ?? null,
    seeds: collectSeeds(options, doc),
  };

  seedInstance(instance, host.seeds, true);
  const frame: Frame = { instance, path, scope: instance.scope, slots: null };
  const { steps } = buildPlan(built);
  instance.owner.run(() => {
    if (shouldHydrate) {
      bindSteps(host, steps, frame, null, null);
    } else {
      clearChildren(target);
      for (const node of createSteps(host, steps, frame, null, null)) {
        target.appendChild(node);
      }
    }
    startInstance(instance);
  });
  return instance;
}

/** Move the nodes of `block` to follow `cursor`; returns the last node placed. */
function moveBlock(block: Area, cursor: Node | null): Node | null {
  const parent = block.open.parentNode;
  if (!parent) {
    return cursor;
  }
  let node: Node | null = block.open;
  while (node) {
    const next: Node | null = node === block.close ? null : node.nextSibling;
    if ((cursor ? cursor.nextSibling : parent.firstChild) !== node) {
      parent.insertBefore(node, cursor ? cursor.nextSibling : parent.firstChild);
    }
    cursor = node;
    node = next;
  }
  return cursor;
}

// --- shared: the pieces both passes need -----------------------------------------------------------

/** What a component tag resolves to before either pass touches the DOM: instance, frame, carry (2.9). */
function openComponent(
  host: Host,
  step: ComponentStep,
  frame: Frame,
  declared: ReadonlySet<string>,
): { carried: Carried; child: Frame; instance: Instance; root: ElementStep | null } {
  const path = buildChildPath(frame.path, step.site);
  const root = singleRootElement(step.component);
  const carried = carryTag(step, frame.scope, frame.path, declared, root);
  const instance = createInstance(step.component, { path, props: carried.split.props });
  frame.instance.children.add(instance);
  seedInstance(instance, host.seeds, false);
  const child: Frame = { instance, path, scope: instance.scope, slots: readSlots(step, frame) };

  const sources: AttrSource[] = [{ bind: step.bind, scope: frame.scope, specs: step.attrs }];
  // A prop the parent recomputes reaches the child as a write to its prop signal, and the child's own
  // bindings are what notice it: props are signals, not a second copy of the parent's data (2.2, 3).
  effect(() => {
    for (const entry of splitTag(collectEntries(sources), declared).propEntries) {
      instance.setProp(entry.key, entry.value);
    }
  });
  return { carried, child, instance, root };
}

/** The first branch whose test holds, or none when the chain has no `m-else` (2.7). */
function pickBranch(step: IfStep, frame: Frame): Branch | null {
  for (const branch of step.branches) {
    if (branch.test && !branch.test.run(frame.scope)) {
      continue;
    }
    return branch;
  }
  return null;
}

/** Put the items back in source order, leaving a block that is already in place untouched. */
function placeItems(area: Area, order: string[], live: Map<string, Item>): void {
  let cursor: Node | null = area.open;
  for (const key of order) {
    const item = live.get(key);
    if (!item) {
      continue;
    }
    cursor = moveBlock(item.area, cursor);
  }
}

/** The node a region lives in; a pair still in a fragment has one as soon as the fragment is placed. */
function readAreaParent(area: Area): Node {
  const parent = area.open.parentNode ?? area.close.parentNode;
  if (!parent) {
    throw new MoteError('E_HYDRATION_MISMATCH', { detail: 'a marked region was removed from the document' });
  }
  return parent;
}

/** What a control holds now, for the write-back of a two-way name (2.3). */
function readControl(el: Element, name: string): unknown {
  const control = asControl(el);
  if (name === 'checked') {
    return control.checked;
  }
  if (name === 'selected') {
    return control.selected;
  }
  return control.value;
}

/** Slot bodies the parent handed down, in the parent's scope (2.10). */
function readSlots(step: ComponentStep, frame: Frame): null | Record<string, SlotContent> {
  const names = Object.keys(step.slots);
  if (names.length === 0) {
    return null;
  }
  const out: Record<string, SlotContent> = {};
  for (const name of names) {
    out[name] = { path: frame.path, scope: frame.scope, steps: step.slots[name]! };
  }
  return out;
}

/** The `__state__` element a page render embedded, when the document has one (4). */
function readStateElement(doc: Document): null | string {
  return doc.getElementById(STATE_ELEMENT_ID)?.textContent ?? null;
}

/** Take a region out of the document, markers and all: an item the source dropped (2.7). */
function removeArea(area: Area): void {
  const parent = readAreaParent(area);
  clearArea(area);
  parent.removeChild(area.close);
  parent.removeChild(area.open);
}

/** The child an outlet is given, addressed by the element that holds it: an id the server used too (2.13). */
function resolveOutletChild(
  host: Host,
  step: ElementStep,
  frame: Frame,
): null | { child: Frame; component: Component; content: OutletContent; instance: Instance } {
  const resolver = host.outlet;
  if (!resolver) {
    return null;
  }
  const path = buildSiteId(frame.path, step.site);
  const content = resolver({ depth: host.depth, id: path, path: frame.path, site: step.site });
  if (!content) {
    return null;
  }
  const component = asComponent(content.component);
  const instance = createInstance(component, { path, props: content.props ?? {} });
  // The page dies with the layout that carries it, exactly like a component tag's child.
  frame.instance.children.add(instance);
  seedInstance(instance, host.seeds, false);
  return { child: { instance, path, scope: instance.scope, slots: null }, component, content, instance };
}

function runEvent(spec: EventSpec, frame: Frame, event: Event): void {
  if (spec.kind === 'inline') {
    spec.body?.(frame.scope, event);
    return;
  }
  if (spec.kind === 'direct') {
    call(spec.fn, event);
    return;
  }
  // `native` is left to the browser: the attribute is in the markup and CSP decides whether it runs (2.6).
  if (spec.kind !== 'handler' || !spec.path) {
    return;
  }
  call(readPath(frame.scope, spec.path), event);
}

/**
 * Server values into this instance's own signals, before anything is bound.
 *
 * Only the root's props arrive from the snapshot: a child's props come back through its parent's scope,
 * which is what `renderToString` recorded rather than a second copy of the same data (4).
 */
function seedInstance(instance: Instance, seeds: Map<string, unknown>, isRoot: boolean): void {
  for (const [name, field] of instance.fields) {
    const id = buildStateId(instance.path, name);
    if (seeds.has(id)) {
      field.signal.set(seeds.get(id));
    }
  }
  if (!isRoot) {
    return;
  }
  for (const [name, source] of instance.propSignals) {
    const id = buildStateId(instance.path, name);
    if (seeds.has(id)) {
      source.set(seeds.get(id));
    }
  }
}

/**
 * The half of the contract that belongs to a document: `mount`, then `watch` (3).
 *
 * A watcher starts from the value the field holds at mount, so the initial render never counts as a change.
 */
function startInstance(instance: Instance): void {
  const { definition } = instance.component;
  const { scope } = instance;
  untrack(() => definition.mount?.(scope, scope.props as Members));
  for (const [field, watcher] of Object.entries(definition.watch ?? {})) {
    const name = camelName(field);
    let isStarted = false;
    let previous: unknown;
    effect(() => {
      const next = scope[name];
      if (!isStarted) {
        isStarted = true;
        previous = next;
        return;
      }
      if (Object.is(next, previous)) {
        return;
      }
      const was = previous;
      previous = next;
      untrack(() => {
        watcher(next, was);
      });
    });
  }
}

/**
 * Reconcile an `m-for` region with its source.
 *
 * Items are matched by key, never by position: a node that keeps its key keeps its listeners, its focus and
 * whatever the user typed into it (2.7). A key that is new gets built by the create path; one that left is
 * disposed with the scope that owns its bindings. The order is fixed up afterwards by moving node runs, so
 * reversing a list is a handful of `insertBefore` calls rather than a rebuild.
 */
function syncItems(region: EachRegion, live: Map<string, Item>): void {
  const { area, frame, step } = region;
  const seen = new Set<string>();
  const kept = new Map<string, Item>();
  const order: string[] = [];
  let position = 0;
  for (const value of listValues(step.source.run(frame.scope))) {
    const index = position;
    const probe = loopScope(frame.scope, step.item, value, step.index, index) as Members;
    const key = readItemKey(step, probe, index, seen);
    position += 1;
    order.push(key);
    const item = live.get(key);
    if (item) {
      item.value.set(value);
      item.position.set(index);
      kept.set(key, item);
      continue;
    }
    kept.set(key, addItem(region, key, value, index));
  }
  for (const [key, item] of live) {
    if (kept.has(key)) {
      continue;
    }
    item.scope.dispose();
    removeArea(item.area);
  }
  live.clear();
  for (const [key, item] of kept) {
    live.set(key, item);
  }
  placeItems(area, order, live);
}

/** The text node a `<!--mt-->` owns; an empty server value left no node to take over. */
function textNode(host: Host, marker: Comment): Text {
  const next = marker.nextSibling;
  if (next && next.nodeType === 3) {
    return next as Text;
  }
  const node = host.doc.createTextNode('');
  marker.parentNode?.insertBefore(node, next);
  return node;
}

/**
 * Content a parser reads as characters — a `<textarea>` body, a `<title>` — has nowhere to put a marker, so
 * the element carries the binding instead: one effect writes the whole text, and the model writes back (2.4).
 */
function wireContent(host: Host, el: Element, step: ElementStep, frame: Frame): void {
  effect(() => {
    writeContent(host, el, extractText(step, frame));
  });
  const path = contentModel(step);
  if (!path) {
    return;
  }
  // A control reports its model as the user changes it; the write and the render are one loop (2.3, 2.4).
  el.addEventListener('input', () => {
    batch(() => {
      writePath(frame.scope, path, asControl(el).value);
    });
  });
}

/**
 * One listener for an `<a m-link>`: the destination is the `href`, the router decides the rest (2.13).
 *
 * A modified click and anything but the left button belong to the browser — new tab, new window, save link
 * as — and a handler answering `false` leaves the event alone, which is how a destination the client does
 * not know still reaches the server.
 */
function wireLink(host: Host, el: Element): void {
  const handler = host.link;
  if (!handler) {
    return;
  }
  el.addEventListener('click', (event) => {
    const click = event as MouseEvent;
    if (click.defaultPrevented || click.button !== 0) {
      return;
    }
    if (click.metaKey || click.ctrlKey || click.shiftKey || click.altKey) {
      return;
    }
    const href = el.getAttribute('href');
    if (href === null || href === '') {
      return;
    }
    if (handler(href, el, click) !== false) {
      click.preventDefault();
    }
  });
}

/** What the 2.9 wrapper carries: the fall-through names, the merged class, and no prop of the child. */
function wrapperRead(
  step: ComponentStep,
  declared: ReadonlySet<string>,
  frame: Frame,
): () => { class: null | string; entries: AttrEntry[] } {
  return () => {
    const split = splitTag(collectEntries([{ bind: step.bind, scope: frame.scope, specs: step.attrs }]), declared);
    const taken = new Set<string>([
      ...split.propEntries.map((entry) => entry.name.toLowerCase()),
      'is',
      ...split.attrs.map((entry) => entry.name.toLowerCase()),
    ]);
    return {
      class: mergeClass(step.classAttr, step.bind, frame.scope),
      entries: [...split.attrs, ...collectEntries([{ bind: step.bind, scope: frame.scope, skip: taken, specs: [] }])],
    };
  };
}

function writeContent(host: Host, el: Element, text: string): void {
  let only =
    el.firstChild && el.firstChild === el.lastChild && el.firstChild.nodeType === 3 ? (el.firstChild as Text) : null;
  if (!only && el.firstChild) {
    clearChildren(el);
  }
  if (!only) {
    only = host.doc.createTextNode(text);
    el.appendChild(only);
  } else if (only.data !== text) {
    only.data = text;
  }
  if (el.tagName.toLowerCase() !== 'textarea') {
    return;
  }
  const model = asControl(el);
  // A field that already shows the text is left alone: writing `value` moves the caret to the end (2.4).
  if (model.value !== text) {
    model.value = text;
  }
}

/** Inline HTML handlers belong on the tag as text; the framework's own forms never appear there (2.6). */
function writeNative(el: Element, events: readonly EventSpec[]): void {
  for (const event of events) {
    if (event.kind === 'native' && event.literal !== null) {
      el.setAttribute(`on${event.name}`, event.literal);
    }
  }
}
