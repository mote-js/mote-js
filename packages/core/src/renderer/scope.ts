/**
 * The instance: a component definition plus the scope its expressions read.
 *
 * One object plays three roles, and the split matters:
 *
 * - `scope` is what `with (scope)` sees. State fields are accessor properties, so a template read
 *   subscribes (`{title}` is the value, not the box — 2.1) and a template write goes through to the
 *   signal (`{count++}`, `{done = true}`).
 * - `state` is the same object handed to `computed`, `watch`, `mount` and the event handlers, which is
 *   what 3 promises: `s.count++` inside a handler is the same write as in a template.
 * - `signals` is the snapshot surface: the state field names in declaration order, so a server render
 *   and the client that restores it agree on what `id` means without shipping a graph.
 *
 * Props are signals too. A parent binding (`<card title="{x}">`) writes into them, and the child
 * re-renders because its own effects read them.
 */

import { createScope, type Scope, type Signal, signal, untrack } from '../signals/index.js';
import { type Component, type ComponentDefinition, camelName, type Members } from './component.js';

import type { SnapshotEntry } from './serialize.js';

/** A value source: a signal or a computed, both of which the contract allows in `state` and `computed`. */
type Box = {
  get(): unknown;
  peek(): unknown;
  set?(next: unknown): void;
};

export type CreateInstanceOptions = {
  /** Instance path fragment; the renderer composes it from the site id. */
  path?: string;
  /** Props as the parent wrote them, kebab-case or camelCase (2.5). */
  props?: Members;
};

/** A state or prop field the snapshot can carry. */
export type Field = {
  readonly name: string;
  readonly signal: Signal<unknown>;
};

export type Instance = {
  /** Children rendered inside this instance, so a teardown reaches them. */
  readonly children: Set<Instance>;
  readonly component: Component;
  /** Runs `unmount` and disposes the region. Idempotent. */
  dispose(): void;
  /** Restorable fields by name. */
  readonly fields: ReadonlyMap<string, Field>;
  /** Region owning this instance's effects; disposing it stops every binding. */
  readonly owner: Scope;
  /** Position in the instance tree: root is `''`, a child adds its site id, a list item adds `#n`. */
  readonly path: string;
  /** Prop names read during the render; only the root instance's props need carrying over. */
  readonly propReads: Set<string>;
  /** A prop's signal, for a parent that binds one. */
  propSignal(name: string): Signal<unknown> | undefined;
  /** Prop signals by camelCase name, so a parent can bind one (2.2: props keep their JS type). */
  readonly propSignals: ReadonlyMap<string, Signal<unknown>>;
  /** State fields read during the render; the snapshot is exactly this set. */
  readonly reads: Set<string>;
  /** The `with` target and the `s` argument of contract callbacks. */
  readonly scope: Members;
  /** Writes a prop from the parent (2.2: props keep their JS type). */
  setProp(name: string, value: unknown): void;
};

/** Definition keys that are contract, not scope members. */
const RESERVED = new Set([
  'components',
  'computed',
  'constants',
  'critical',
  'head',
  'helpers',
  'mount',
  'name',
  'props',
  'state',
  'template',
  'unmount',
  'watch',
]);

/** `computed` readers the scope may claim: a state field of the same name already owns the spelling (3). */
function bindComputed(accessors: Map<string, () => unknown>, scope: Members, taken: Set<string>): void {
  for (const [name, read] of accessors) {
    if (taken.has(name)) {
      continue;
    }
    defineRead(scope, name, read);
    taken.add(name);
  }
}

/**
 * Props as readers and writers, so `{title}` and `props.title` are one value and a write lands on the
 * signal the parent bound (2.2, 3). A prop read is recorded: only those reach a page's snapshot (4).
 */
function bindProps(
  propNames: ReadonlySet<string>,
  props: ReadonlyMap<string, Signal<unknown>>,
  reads: Set<string>,
  scope: Members,
  taken: Set<string>,
): void {
  for (const name of propNames) {
    if (taken.has(name)) {
      continue;
    }
    const source = props.get(name);
    if (source === undefined) {
      continue;
    }
    defineRead(
      scope,
      name,
      () => {
        reads.add(name);
        return source.get();
      },
      (next) => {
        source.set(next);
      },
    );
    taken.add(name);
  }
}

/** State fields as members: a template read subscribes, a template write goes through to the signal (3). */
function bindStateFields(reads: Set<string>, scope: Members, signals: Map<string, Field>, taken: Set<string>): void {
  for (const field of signals.values()) {
    defineRead(
      scope,
      field.name,
      () => {
        reads.add(field.name);
        return field.signal.get();
      },
      (next) => {
        field.signal.set(next);
      },
    );
    taken.add(field.name);
  }
}

/** `constants`, `helpers`, and whatever else the definition carries, in one spelling, first writer wins (3). */
function bindStatics(definition: ComponentDefinition, scope: Members, taken: Set<string>): void {
  for (const group of [definition.constants, definition.helpers]) {
    for (const [raw, value] of Object.entries(group ?? {})) {
      const name = camelName(raw);
      if (taken.has(name)) {
        continue;
      }
      scope[name] = value;
      taken.add(name);
    }
  }

  for (const [raw, value] of Object.entries(definition)) {
    const name = camelName(raw);
    if (RESERVED.has(raw) || taken.has(name)) {
      continue;
    }
    scope[name] = value;
    taken.add(name);
  }
}

/** Instance path of a child rendered at a site of this instance. */
export function buildChildPath(path: string, site: number): string {
  return buildSiteId(path, site);
}

/** Instance path of one item of a list: the loop's id and the item's key. */
export function buildItemPath(path: string, site: number, key: number | string): string {
  // The key reaches a marker in an HTML comment and a `data-m-h` attribute, so it is escaped rather than
  // flattened: a slug in a Cyrillic project collapsed to a row of underscores the moment the escape was a
  // character class, and the list then bound one item twice. `encodeURIComponent` keeps the safe characters
  // readable and turns the rest into bytes, which is what makes two different keys two different markers;
  // the dashes go last because `--` is where a comment ends. Both interpreters build the id the same way,
  // which is the only reason they can still find each other.
  const escaped = encodeURIComponent(String(key)).replaceAll('--', '%2D%2D').replace(/-$/, '%2D');
  return `${buildSiteId(path, site)}#${escaped}`;
}

/**
 * Absolute id of a binding site: the instance path and the number the plan gave the site.
 *
 * Instances of one component share a plan, so a bare site number would collide the moment the
 * component is used twice, or renders inside a list. The path makes the id unique across the page,
 * and the client looks markers up by that id instead of walking the tree in lockstep with the plan:
 * an HTML parser re-normalises a document (implied `tbody`, a dropped `<caption>`), and a positional
 * walk breaks the first time it does.
 */
export function buildSiteId(path: string, site: number): string {
  return path === '' ? `s${site}` : `${path}.${site}`;
}

/** Snapshot id of a state or prop field: which instance, which name (see `serialize.ts`). */
export function buildStateId(path: string, field: string): string {
  return path === '' ? field : `${path}|${field}`;
}

/** An object whose keys read and write the given signal map (props view, 3). */
function buildView(sources: ReadonlyMap<string, Signal<unknown>>, onRead?: (name: string) => void): Members {
  // `Object.create(null)` answers `any`; the view is the members object the function promises (3).
  const view = Object.create(null) as Members;
  for (const [name, source] of sources) {
    defineRead(
      view,
      name,
      () => {
        onRead?.(name);
        return source.get();
      },
      (next) => {
        source.set(next);
      },
    );
  }
  return view;
}

/**
 * The values a live instance holds, in the shape `mount` restores from (8).
 *
 * The server's snapshot is the narrower document: only the fields a render read, because only those reached
 * the markup, and only their JSON, because bytes travel. A hot re-mount asks the opposite question — what
 * should survive the code underneath it — so this takes every state field of the instance and of everything
 * inside it, and keeps the values themselves rather than encoded copies of them.
 *
 * Props are deliberately not carried. A page's `params`, `url` and `data` come back from the route table the
 * new module was just built from, and a child's from its parent's scope, so restoring what the old chain held
 * would put a stale answer where a fresh one was about to arrive (5, 6).
 */
export function captureState(instance: Instance, into: SnapshotEntry[] = []): SnapshotEntry[] {
  for (const [name, field] of instance.fields) {
    into.push({ id: buildStateId(instance.path, name), value: field.signal.peek() });
  }
  for (const child of instance.children) {
    captureState(child, into);
  }
  return into;
}

/** Builds the instance scope for one component (3, 2.1). */
export function createInstance(component: Component, options: CreateInstanceOptions = {}): Instance {
  const { definition } = component;
  const owner = createScope();
  const signals = new Map<string, Field>();
  const props = new Map<string, Signal<unknown>>();

  const declared = normalizeNames(definition.props ?? {});
  const given = normalizeNames(options.props ?? {});
  const propNames = new Set([...Object.keys(declared), ...Object.keys(given)]);
  for (const name of propNames) {
    props.set(name, signal(name in given ? given[name] : declared[name]));
  }

  const reads = new Set<string>();
  const propReads = new Set<string>();

  // `state()` is a factory, and the values it creates belong to this instance's lifetime.
  // The view records reads too: a prop consumed by `state(props)` still has to reach the snapshot,
  // because on the client nothing else can supply it (4).
  const propsView = buildView(props, (name) => {
    propReads.add(name);
  });
  // A `state` written outside TypeScript can forget to answer, and a component with no state is a component
  // with an empty one rather than a crash on the entries of nothing (3).
  const stated = owner.run((): Members | undefined =>
    definition.state ? untrack(() => definition.state!(propsView)) : {},
  );
  for (const [raw, value] of Object.entries(stated ?? {})) {
    const name = camelName(raw);
    signals.set(name, { name, signal: isBox(value) ? (value as Signal<unknown>) : signal(value) });
  }

  const scope = Object.create(null) as Members;
  const taken = new Set<string>();

  bindStateFields(reads, scope, signals, taken);
  bindComputed(prepareComputed(definition, scope, propsView), scope, taken);
  bindProps(propNames, props, propReads, scope, taken);
  bindStatics(definition, scope, taken);

  scope['props'] = propsView;

  let isDisposed = false;

  const instance: Instance = {
    children: new Set(),
    component,

    dispose(): void {
      if (isDisposed) {
        return;
      }
      isDisposed = true;
      untrack(() => definition.unmount?.(scope, propsView));
      // Nothing detaches a child from this set on its way out — a child only clears its own — so the set can be
      // walked while it is being disposed.
      for (const child of instance.children) {
        child.dispose();
      }
      instance.children.clear();
      owner.dispose();
    },
    fields: signals,
    owner,
    path: options.path ?? '',
    propReads,

    propSignal(name): Signal<unknown> | undefined {
      return props.get(camelName(name));
    },
    propSignals: props,
    reads,
    scope,

    setProp(name, value): void {
      const source = props.get(camelName(name));
      if (source) {
        source.set(value);
      }
    },
  };

  return instance;
}

function defineRead(target: Members, name: string, get: () => unknown, set?: (next: unknown) => void): void {
  Object.defineProperty(target, name, {
    configurable: true,
    enumerable: true,
    get,
    // A property without a setter is read-only, and in sloppy mode the write would be ignored:
    // `scope.count = 1` outside `with` must not silently drop.
    set:
      set ??
      ((_value: unknown) => {
        throw new TypeError(`"${name}" is read-only in this scope`);
      }),
  });
}

function isBox(value: unknown): boolean {
  if (value === null || typeof value !== 'object') {
    return false;
  }
  const candidate = value as Box;
  return typeof candidate.get === 'function' && typeof candidate.peek === 'function';
}

/** Declared and passed names compared in one spelling: `is-primary` and `isPrimary` are one prop. */
function normalizeNames(source: Members): Members {
  const out = Object.create(null) as Members;
  for (const [raw, value] of Object.entries(source)) {
    out[camelName(raw)] = value;
  }
  return out;
}

/**
 * Values a `computed` section resolves to, as readers.
 *
 * A box (signal, computed) is unwrapped; a function is called with `(s, props)` and its result unwrapped
 * too, because 3 allows both shapes and the fixture of step 3 uses the second (`label: () => 'steps'`).
 * Calling on every read keeps the derivation honest without a cache the template could not invalidate —
 * `computed()` from the signals module is what an author reaches for when memoizing matters.
 */
function prepareComputed(
  definition: ComponentDefinition,
  scope: Members,
  propsView: Members,
): Map<string, () => unknown> {
  const out = new Map<string, () => unknown>();
  for (const [raw, value] of Object.entries(definition.computed ?? {})) {
    const name = camelName(raw);
    if (isBox(value)) {
      const box = value as Box;
      out.set(name, () => box.get());
      continue;
    }
    if (typeof value === 'function') {
      const fn = value as (s: Members, props: Members) => unknown;
      out.set(name, () => {
        const result = fn(scope, propsView);
        return isBox(result) ? (result as Box).get() : result;
      });
      continue;
    }
    out.set(name, () => value);
  }
  return out;
}

export type { Box };
export { isBox };
