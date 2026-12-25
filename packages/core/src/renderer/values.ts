/**
 * Value rules the two interpreters share.
 *
 * Whether an attribute is drawn, what a `{}` becomes in text, how two `class` values mix: these are the
 * clauses of 2.2, 2.3 and 2.8, and the server and the client must answer them identically — otherwise
 * the first client update changes markup that the server had already written, and hydration is broken
 * in a way that only shows up as a flicker.
 */

import { MoteError } from '../err-code/index.js';
import { BOOLEAN_ATTRIBUTES, isKnownDomAttribute } from '../template/html-data.js';
import { camelName, type Members } from './component.js';
import { type Box, isBox } from './scope.js';

import type { AttrSpec, ComponentStep, EachStep, ElementStep, EventSpec, Expr, Inherit } from './instructions.js';

/**
 * One name on a tag, together with where it came from.
 *
 * Both interpreters walk this list: the server turns it into attribute text, the client into bindings.
 * `spec` and `bindKey` are what a binder re-evaluates — a written attribute re-runs its own expression,
 * an `m-bind` key re-runs the whole object, because the object is the thing the expression reads.
 */
export type AttrEntry = {
  /** The `m-bind` expression the key was read from (2.5), `null` for a written attribute. */
  readonly bind: Expr | null;
  readonly bindKey: null | string;
  readonly boolean: boolean;
  /** The signal a key of `m-bind` named (2.5): read for the value, written by a two-way binding. */
  readonly box: Box | null;
  readonly dynamic: boolean;
  readonly isClass: boolean;
  /** A function that arrived under an `on*` name: a listener, not an attribute (2.6). */
  readonly isEvent: boolean;
  /** camelCase form, for prop matching. */
  readonly key: string;
  /** Attribute spelling: as written for an attribute, kebab-cased for an `m-bind` key (2.5). */
  readonly name: string;
  readonly scope: Members;
  readonly spec: AttrSpec | null;
  readonly value: unknown;
};

/** Where a group of names comes from: written attributes plus the `m-bind` object read in one scope. */
export type AttrSource = {
  readonly bind: Expr | null;
  readonly scope: Members;
  /** Names this source may not place: props the child took, or names an earlier source already wrote. */
  readonly skip?: ReadonlySet<string> | undefined;
  readonly specs: readonly AttrSpec[];
};

/** The names one tag carries, and what they mean for the child under it (2.9). */
export type Carried = {
  /** What falls through to the child's single root, `null` when there is nothing to carry. */
  readonly inherit: Inherit | null;
  /** Names the child took as props, lower-cased: they never reach an element (2.9). */
  readonly skip: ReadonlySet<string>;
  readonly split: TagSplit;
  /** Something is carried and the child has no single root, so 2.9 wants a wrapper instead. */
  readonly wrapper: boolean;
};

/** A resolved attribute: `null` value means the attribute is not drawn at all (2.2). */
export type ResolvedAttr = {
  readonly boolean: boolean;
  /** The value was written rather than computed: then an empty string is presence, not absence (2.2). */
  readonly literal: boolean;
  readonly name: string;
  readonly value: null | string;
};

/** A component tag split into what the child receives and what falls through to its root (2.9). */
export type TagSplit = {
  readonly attrs: AttrEntry[];
  readonly class: AttrEntry | null;
  readonly events: AttrEntry[];
  /** The `is` name: the wrapper tag for a child without a single root (2.9). */
  readonly is: AttrEntry | null;
  /** The entries that became props, kept so the renderer can tell `m-bind` not to place them twice (2.9). */
  readonly propEntries: AttrEntry[];
  /** Prop values by camelCase name, handed to `state(props)` (3). */
  readonly props: Members;
};

/** The attribute spelling of a name that is DOM state, not markup: `value`, `checked`, `selected` (2.3). */
const PROPERTY_NAMES = new Set(['checked', 'selected', 'value']);

/** The `m-bind` object of an element, as a list the explicit attributes win over (2.5). */
export function bindEntries(bind: Expr | null, scope: Members): Array<[string, unknown]> {
  const value = bind?.run(scope);
  if (value === null || typeof value !== 'object') {
    return [];
  }
  return Object.entries(value as Members);
}

/**
 * The listeners a tag needs, from the names it carries.
 *
 * A written event attribute is already an `EventSpec`; a function under an `on*` key of `m-bind` is one
 * too (2.5), and it is the only kind the framework can call, because an inline string there belongs to
 * the browser (2.6).
 */
export function boundEvents(entries: readonly AttrEntry[], own: readonly EventSpec[]): EventSpec[] {
  const out = own.slice();
  for (const entry of entries) {
    if (!entry.isEvent) {
      continue;
    }
    out.push({
      body: null,
      fn: entry.value,
      kind: 'direct',
      literal: null,
      name: entry.name.toLowerCase().slice(2),
      path: null,
    });
  }
  return out;
}

/**
 * Splits a component tag once, for both interpreters (2.9).
 *
 * Prop versus attribute is a render-time decision — it needs the child's declarations — and the answer
 * decides three things at once: what `state(props)` sees, what lands on the child's root, and whether a
 * wrapper element is needed. Written twice, the two passes would drift on the first rule they disagree
 * about, and the drift would show up as markup the client cannot find.
 */
export function carryTag(
  step: ComponentStep,
  scope: Members,
  path: string,
  declared: ReadonlySet<string>,
  root: ElementStep | null,
): Carried {
  const split = splitTag(collectEntries([{ bind: step.bind, scope, specs: step.attrs }]), declared);
  const hasCarried =
    split.attrs.length > 0 || split.events.length > 0 || step.classAttr !== null || split.class !== null;
  // `is` picks a wrapper tag, never an attribute of the child's own root (2.9).
  const skip = new Set<string>([...split.propEntries.map((entry) => entry.name.toLowerCase()), 'is']);
  const inherit: Inherit | null =
    root && hasCarried
      ? {
          attrs: split.attrs.map((entry) => entry.spec).filter((spec): spec is AttrSpec => spec !== null),
          bind: step.bind,
          class: step.classAttr,
          events: step.events,
          path,
          scope,
          skip,
        }
      : null;
  return { inherit, skip, split, wrapper: hasCarried && root === null };
}

/**
 * The names a tag ends up carrying.
 *
 * Sources are in priority order and the first one to write a name wins: that is 2.5 inside one tag
 * (an explicit attribute over an `m-bind` key) and 2.9 across two (the child's own attribute over what
 * the parent dropped onto its root).
 */
export function collectEntries(sources: readonly AttrSource[]): AttrEntry[] {
  const out: AttrEntry[] = [];
  const taken = new Set<string>();
  const canPlace = (lower: string, skip: ReadonlySet<string> | undefined, make: () => AttrEntry): boolean => {
    if (skip?.has(lower) === true || taken.has(lower)) {
      return false;
    }
    taken.add(lower);
    out.push(make());
    return true;
  };
  for (const source of sources) {
    for (const spec of source.specs) {
      canPlace(spec.name.toLowerCase(), source.skip, () => ({
        bind: null,
        bindKey: null,
        boolean: spec.boolean,
        box: null,
        dynamic: spec.dynamic,
        isClass: spec.role === 'class',
        isEvent: false,
        key: spec.key,
        name: spec.name,
        scope: source.scope,
        spec,
        value: readAttrValue(spec, source.scope),
      }));
    }
    if (!source.bind) {
      continue;
    }
    for (const [raw, held] of bindEntries(source.bind, source.scope)) {
      // A key that names a signal carries that signal's value (2.1: a name is the value, not the box),
      // and the read is tracked, so the binding follows the signal and not only the object.
      const box = isBox(held) ? (held as Box) : null;
      const value = box ? box.get() : held;
      const name = domAttrName(raw);
      const lower = name.toLowerCase();
      canPlace(lower, source.skip, () => ({
        bind: source.bind,
        bindKey: raw,
        boolean: BOOLEAN_ATTRIBUTES.has(lower),
        box,
        dynamic: true,
        isClass: lower === 'class',
        // A string under `onclick` is HTML inline syntax, the same second form of 2.6; only a function
        // is a listener the framework owns.
        isEvent: /^on[a-z]/.test(lower) && typeof value === 'function',
        key: camelName(raw),
        name,
        scope: source.scope,
        spec: null,
        value,
      }));
    }
  }
  return out;
}

/** The two-way path of a raw-content element, the one `<textarea>` model 2.4 describes. */
export function contentModel(step: ElementStep): null | readonly string[] {
  for (const child of step.children) {
    if (child.k === 'text' && child.twoWay !== null) {
      return child.twoWay;
    }
  }
  return null;
}

/**
 * The drawing rule of 2.2, in one place so both interpreters answer it the same way.
 *
 * A boolean name is the subtle case: `disabled` and `disabled=""` are presence written in the template,
 * while `disabled="{''}"` is a computed falsy value and takes the attribute away. Only an expression
 * result can do that, which is what `literal` records.
 */
export function describeAttr(name: string, value: unknown, isBoolean: boolean, isLiteral: boolean): ResolvedAttr {
  if (isBoolean) {
    if (isLiteral) {
      return { boolean: isBoolean, literal: isLiteral, name, value: stringify(value) };
    }
    return { boolean: isBoolean, literal: isLiteral, name, value: value ? '' : null };
  }
  if (value === null || value === undefined) {
    return { boolean: isBoolean, literal: isLiteral, name, value: null };
  }
  const text = stringify(value);
  // Whitespace between two empty parts is not a value: `class="{a} {b}"` with both empty draws nothing.
  if (text.trim() === '') {
    return { boolean: isBoolean, literal: isLiteral, name, value: null };
  }
  return { boolean: isBoolean, literal: isLiteral, name, value: text };
}

/** The attribute spelling of an `m-bind` key: `ariaLabel` gives `aria-label`, `onclick` stays as it is (2.5). */
export function domAttrName(key: string): string {
  return key.replaceAll(/[A-Z]/g, (ch) => `-${ch.toLowerCase()}`);
}

/** Is any part of a raw-content element's children a `{}` (2.4)? */
export function isContentDynamic(step: ElementStep): boolean {
  return step.children.some((child) => child.k === 'text' && child.dynamic);
}

/**
 * Does a name on a component tag address a prop (2.9).
 *
 * The declaration decides: `props: { disabled: false }` makes `disabled` a prop even though HTML knows
 * the attribute. An undeclared name goes to the DOM when the platform would accept it there, which is
 * what keeps `data-*` and `aria-*` data rather than props (2.11).
 */
export function isPropName(name: string, key: string, declared: ReadonlySet<string>): boolean {
  return declared.has(key) || !isKnownDomAttribute(name);
}

/** What `of` iterates: a list, any iterable, a count, or the values of an object (2.7). */
export function listValues(value: unknown): unknown[] {
  if (value === null || value === undefined) {
    return [];
  }
  if (Array.isArray(value)) {
    return value;
  }
  if (typeof value === 'number') {
    const out: number[] = [];
    for (let i = 0; i < value; i += 1) {
      out.push(i);
    }
    return out;
  }
  if (typeof (value as Iterable<unknown>)[Symbol.iterator] === 'function') {
    return [...(value as Iterable<unknown>)];
  }
  if (typeof value === 'object') {
    return Object.values(value as Members);
  }
  return [value];
}

/**
 * The `class` one tag carries, before the merge of 2.8.
 *
 * A written `class` attribute wins over an `m-bind` key of the same name (2.5), and either may be empty:
 * an empty side contributes nothing to the merge rather than cancelling the other side.
 */
export function mergeClass(spec: AttrSpec | null, bind: Expr | null, scope: Members): null | string {
  if (spec) {
    return describeAttr('class', readAttrValue(spec, scope), false, !spec.dynamic).value;
  }
  if (!bind) {
    return null;
  }
  for (const [raw, held] of bindEntries(bind, scope)) {
    if (raw.toLowerCase() !== 'class') {
      continue;
    }
    const value = isBox(held) ? (held as Box).get() : held;
    return describeAttr('class', value, false, false).value;
  }
  return null;
}

/**
 * `class` merge of 2.8: the first source keeps its words, the second appends the ones it adds.
 *
 * Duplicates drop through a Set, an empty result draws no attribute, and `null` from either side means
 * "nothing here". The renderer passes the component's own class first and the one written on the tag
 * after, which is the order the 2.8 example prints (`class="button primary"`).
 */
export function mergeClasses(first: null | string, second: null | string): null | string {
  const words: string[] = [];
  const seen = new Set<string>();
  for (const source of [first, second]) {
    if (!source) {
      continue;
    }
    for (const word of source.split(/\s+/)) {
      if (word === '' || seen.has(word)) {
        continue;
      }
      seen.add(word);
      words.push(word);
    }
  }
  return words.length === 0 ? null : words.join(' ');
}

/**
 * Does a tag have anything left for the client to bind (4)?
 *
 * The server spends a `data-m-h` marker on a tag by asking this, and the client asks the same question
 * before it looks the tag up. Two answers that differ are a hydration mismatch nobody reports: the
 * binding silently finds nothing.
 */
export function mustBind(
  entries: readonly AttrEntry[],
  events: readonly EventSpec[],
  step: ElementStep,
  inherit: Inherit | null,
): boolean {
  // A link needs the tag to hang its click on, and an outlet needs it as the address the router mounts
  // the page into — the id is both the anchor and the child's instance path (2.13).
  if (events.length > 0 || step.link || step.outlet) {
    return true;
  }
  if (inherit && (inherit.events.length > 0 || inherit.class !== null)) {
    return true;
  }
  // Content the parser reads as text has no marker of its own: the element is its anchor (2.4).
  if (step.rawContent && isContentDynamic(step)) {
    return true;
  }
  for (const entry of entries) {
    if (entry.dynamic || entry.isClass || (entry.spec !== null && entry.spec.twoWay !== null)) {
      return true;
    }
  }
  return false;
}

/** The `class` an element's own template wrote: the first side of the merge of 2.8. */
export function pickClass(specs: readonly AttrSpec[]): AttrSpec | null {
  for (const spec of specs) {
    if (spec.role === 'class') {
      return spec;
    }
  }
  return null;
}

/**
 * The value an attribute carries, before the drawing rules.
 *
 * One `{}` keeps the JS type (2.2: `count="{1}"` is a number, `count="1"` is a string), anything mixed
 * becomes a string. A bare `disabled` yields the empty string, which is presence, not absence (2.2).
 */
export function readAttrValue(spec: AttrSpec, scope: Members): unknown {
  if (!spec.dynamic) {
    return spec.constant;
  }
  if (spec.single) {
    return spec.single.run(scope);
  }
  let out = '';
  for (const part of spec.parts) {
    out += part.kind === 'lit' ? part.text : stringify(part.expr.run(scope));
  }
  return out;
}

/**
 * The key of one `m-for` item: `m-key` when the tag writes one, the position otherwise (2.7).
 *
 * Both interpreters call this with the same source and the same `seen` set, which is what lets the
 * client match a drawn item to a state entry by key instead of by index.
 */
export function readItemKey(step: EachStep, scope: Members, position: number, seen: Set<string>): string {
  if (!step.key) {
    return String(position);
  }
  const key = stringify(step.key.run(scope));
  if (seen.has(key)) {
    throw new MoteError('E_INVALID_DIRECTIVE', {
      attribute: 'm-key',
      detail: `key "${key}" is used twice in one m-for (2.7)`,
    });
  }
  seen.add(key);
  return key;
}

/** Reads the value an expression holds out of a scope, following a `a.b.c` path (2.6 handler names). */
export function readPath(scope: Members, path: readonly string[]): unknown {
  let current: unknown = scope;
  for (const key of path) {
    if (current === null || current === undefined) {
      return undefined;
    }
    current = (current as Members)[key];
  }
  return current;
}

/** The attribute as markup: `null` when 2.2 says it is not drawn. */
export function resolveAttr(spec: AttrSpec, scope: Members): ResolvedAttr {
  return describeAttr(spec.name, readAttrValue(spec, scope), spec.boolean, !spec.dynamic);
}

export function splitTag(entries: readonly AttrEntry[], declared: ReadonlySet<string>): TagSplit {
  const props = Object.create(null) as Members;
  const propEntries: AttrEntry[] = [];
  const attrs: AttrEntry[] = [];
  const events: AttrEntry[] = [];
  let classEntry: AttrEntry | null = null;
  let isEntry: AttrEntry | null = null;
  for (const entry of entries) {
    if (entry.isEvent) {
      events.push(entry);
      continue;
    }
    if (entry.isClass) {
      classEntry = entry;
      continue;
    }
    if (entry.key === 'is') {
      isEntry = entry;
      continue;
    }
    if (isPropName(entry.name, entry.key, declared)) {
      props[entry.key] = entry.value;
      propEntries.push(entry);
      continue;
    }
    attrs.push(entry);
  }
  return { attrs, class: classEntry, events, is: isEntry, propEntries, props };
}

/** Text and attribute rendering of a value (2.1, 2.2). */
export function stringify(value: unknown): string {
  if (value === null || value === undefined) {
    return '';
  }
  if (typeof value === 'string') {
    return value;
  }
  // A bigint has no JSON form; its digits are what an author means by printing it (2.1).
  if (typeof value === 'bigint' || typeof value === 'symbol') {
    return value.toString();
  }
  // A date is the one object whose text an author reads: ISO, without the quotes JSON would add.
  if (value instanceof Date) {
    return value.toISOString();
  }
  // A number prints as itself: `JSON.stringify` would answer `null` for `NaN`, which no author wrote (2.1).
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  if (typeof value === 'object') {
    // An object in text is its data; a structure JSON cannot express (a cycle) falls back to the tag
    // rather than throwing out of a render.
    const tag = Object.prototype.toString.call(value);
    try {
      // The library types `JSON.stringify` as always answering, and it does not: an object whose `toJSON`
      // returns nothing comes back missing, and the tag is the text of the value instead.
      const written = JSON.stringify(value) as string | undefined;
      return written ?? tag;
    } catch {
      return tag;
    }
  }
  // A function is what is left, and its source is the text an author wrote: printing the tag instead would
  // hide the one thing that identifies it (2.1).
  if (typeof value === 'function') {
    return value.toString();
  }
  // Every `typeof` has its branch by now, so this only answers a value the narrowing cannot see — and the tag
  // is the one text that never claims to be the author's (2.1).
  return Object.prototype.toString.call(value);
}

/** The wrapper tag of 2.9: what `is` says, `div` when the tag does not. */
export function wrapperName(step: ComponentStep, split: TagSplit, scope: Members): string {
  // The `wrapper` attribute and the `is` name answer the same question, so whichever is present decides; an
  // absent one is text nothing names, which is the div below (2.9).
  const named = step.wrapper ? readAttrValue(step.wrapper, scope) : split.is?.value;
  const written = stringify(named);
  return written.trim() === '' ? 'div' : written;
}

/** Where a two-way name writes (2.3, 2.5): a scope path, or the signal an `m-bind` key carried. */
export function writeBack(entry: AttrEntry): ((value: unknown) => void) | null {
  const path = entry.spec?.twoWay ?? null;
  if (path) {
    return (value) => {
      writePath(entry.scope, path, value);
    };
  }
  if (entry.box && PROPERTY_NAMES.has(entry.name.toLowerCase())) {
    const { box } = entry;
    return (value) => box.set?.(value);
  }
  return null;
}

/** The event a control reports its model on: text edits as they happen, a choice when it settles (2.3). */
export function writeBackEvent(name: string): string {
  return name === 'checked' || name === 'selected' ? 'change' : 'input';
}

/**
 * Writes back along a two-way path (2.3).
 *
 * The first name is a scope accessor, so a state field is written through its signal and the change
 * propagates. A deeper path (`user.email`) mutates the object the signal holds: signals compare by
 * reference, so a mutation inside an object is not a change to the value — the model is updated and the
 * next read of `user` sees it, and only an author who re-set the signal gets a re-render.
 */
export function writePath(scope: Members, path: readonly string[], value: unknown): void {
  if (path.length === 0) {
    return;
  }
  if (path.length === 1) {
    const name = path[0]!;
    scope[name] = value;
    return;
  }
  let holder: unknown = scope;
  for (let i = 0; i < path.length - 1; i += 1) {
    holder = (holder as Members)[path[i]!];
  }
  if (holder === null || typeof holder !== 'object') {
    return;
  }
  (holder as Members)[path[path.length - 1]!] = value;
}

export { PROPERTY_NAMES };
