/**
 * The component contract (3).
 *
 * A module is a folder — `index.html` for markup, `index.client.ts` for logic (1.1) — and the logic
 * file's default export is the component: `constants`, `helpers`, a `state` factory, `computed`,
 * `watch`, event handlers, lifecycle. `defineComponent` is that object with the renderer's additions
 * (parsed template, registry), and because a bare default export already has the right shape, a
 * project can skip the wrapper: `asComponent` accepts either.
 *
 * Nothing here touches the DOM. The plan the renderer walks is built from the template in
 * `instructions.ts`, and `Component.plan()` caches it per component so a hundred instances share one
 * tree of steps.
 */

import { MoteError } from '../err-code/index.js';
import { parseTemplate } from '../template/index.js';

import type { ParsedTemplate } from '../template/index.js';

/** A component the renderer can work with. */
export type Component<P extends Members = Members> = {
  /** Template AST, parsed and validated on first use. */
  ast(): ParsedTemplate;
  readonly definition: ComponentDefinition<P>;
  readonly name: string;
  /** Tag lookup for this component's template: own registry first, then the global one (1.8). */
  resolve(tag: string): Component | null;
};

export type ComponentDefinition<P extends Members = Members> = {
  /** Event handlers (`onclick`, `onsubmit`) and any other name an expression may reach. */
  [member: string]: unknown;
  /** Tags this component may use, so a template can be rendered before the global registry exists. */
  components?: Record<string, Component | ComponentDefinition>;
  /** Derived values: a function is called with `(s, props)`, a signal or computed is unwrapped. */
  computed?: Members;
  /** Module-level values, readable in the template as bare names. */
  constants?: Members;
  /**
   * The component's styles belong to the first paint (7.4).
   *
   * A flag the build and the server read and the renderer never does: it says the folder's `index.css` is
   * inlined into `<head>` instead of being left as a stylesheet the browser fetches. Nothing breaks without
   * it — a linked sheet renders the same page one request later.
   */
  critical?: boolean;
  /**
   * The route's `<head>` pieces (5): markup, fields, or fields as a function of props. Read by the router,
   * never by the renderer — a template has no reason to render its own title.
   */
  head?: ((props: Members) => HeadFields | null | string) | HeadFields | string;
  /** Module-level functions, readable in the template as bare names. */
  helpers?: Members;
  /** Runs after the instance is in the document (client only; the server renders without mounting). */
  mount?(s: Members, props: P): void;
  /** Display name for errors and devtools; taken from the folder when omitted. */
  name?: string;
  /** Declared props with defaults (2.2, 2.9): the name set decides attribute-vs-prop. */
  props?: P;
  /** Instance state: a plain field is wrapped in a signal, a signal is kept as it is. */
  state?(props: P): Members;
  /**
   * The module's markup. A string is parsed once and cached; a `ParsedTemplate` is what the build
   * hands over when the template is already compiled.
   */
  template?: ParsedTemplate | string;
  /** Runs before the instance leaves the document; cleanups registered in the scope also run. */
  unmount?(s: Members, props: P): void;
  /** Side effects on state change, activated after `mount`. */
  watch?: Record<string, Watcher>;
};

/**
 * What a component says belongs in `<head>` (5), as fields rather than as markup.
 *
 * `title` and `description` are the two the router reads for `document.title` and the meta tag; `meta` is a
 * run of markup for everything else, because a head is mostly attributes and writing them as an object would
 * invent a second, smaller template language.
 */
export type HeadFields = {
  [extra: string]: unknown;
  description?: string;
  meta?: string;
  title?: string;
};

/** Any open record of template-visible values: props, state fields, scope members. */
export type Members = {
  [name: string]: unknown;
};

/** A watcher: runs after `mount`, once per actual change of the field. */
export type Watcher = (next: unknown, prev: unknown) => void;

/** Declared prop names, computed once per definition. */
const propNames = new WeakMap<object, Set<string>>();

/** Components usable by every template, filled by the build (step 5) or by hand. */
const registry = new Map<string, Component>();

/** Accepts a definition or an already-built component. */
export function asComponent<P extends Members>(value: Component<P> | ComponentDefinition<P>): Component<P> {
  return isComponent(value) ? value : buildComponent(value);
}

function buildComponent<P extends Members>(definition: ComponentDefinition<P>): Component<P> {
  let cached: null | ParsedTemplate = null;
  // One wrapper per tag: the plan cache below is keyed by component identity, so a fresh object on every
  // `resolve` would re-parse and re-plan a child for each render.
  const resolved = new Map<string, Component>();

  return {
    ast(): ParsedTemplate {
      if (cached) {
        return cached;
      }
      const { template } = definition;
      if (template === undefined) {
        throw new MoteError('E_TEMPLATE_MISSING', { component: this.name });
      }
      if (typeof template !== 'string') {
        cached = template;
        return cached;
      }
      const parsed = parseTemplate(template, { file: `${this.name}.html`, keepComments: true });
      if (parsed.diagnostics.length > 0) {
        const first = parsed.diagnostics[0]!;
        throw new MoteError(first.code, {
          component: this.name,
          detail: first.detail,
          others: parsed.diagnostics.length - 1,
        });
      }
      cached = parsed;
      return cached;
    },
    definition,
    name: definition.name ?? 'component',

    resolve(tag: string): Component | null {
      const hit = resolved.get(tag);
      if (hit) {
        return hit;
      }
      const own = definition.components?.[tag];
      const found = own ? asComponent(own) : (registry.get(tag) ?? null);
      if (found) {
        resolved.set(tag, found);
      }
      return found;
    },
  };
}

/** kebab-case on the tag, camelCase in the object (2.5): `is-primary` addresses the `isPrimary` prop. */
export function camelName(name: string): string {
  return name.includes('-') ? name.replaceAll(/-([a-z0-9])/g, (_, ch: string) => ch.toUpperCase()) : name;
}

/** Empties the global registry. Test hook; the per-component `components` map is untouched. */
export function clearComponentRegistry(): void {
  registry.clear();
}

/**
 * Declares a component (3).
 *
 * The returned object keeps the definition's own types: `defineComponent` is a pass-through at
 * runtime and a typing site in source, which is why the type-checker of step 3 accepts a bare
 * default export of the same shape.
 */
export function defineComponent<P extends Members>(definition: ComponentDefinition<P>): Component<P> {
  return buildComponent(definition);
}

function isComponent<P extends Members>(value: Component<P> | ComponentDefinition<P>): value is Component<P> {
  // A definition reaches this as a plain object from source the framework did not type, so both halves of
  // the built shape are asked for rather than assumed.
  const built = value as Partial<Component<P>>;
  return typeof built.ast === 'function' && built.definition !== undefined;
}

/**
 * The camelCase names the definition declares as props (2.9).
 *
 * This set is what tells a prop from an attribute on a component tag, so a declaration is not only
 * typing: a component that takes props lists them, the way 2.2 requires for the name check too.
 */
export function listDeclaredProps(component: Component): ReadonlySet<string> {
  const { definition } = component;
  const hit = propNames.get(definition);
  if (hit) {
    return hit;
  }
  const names = new Set<string>(Object.keys(definition.props ?? {}).map(camelName));
  propNames.set(definition, names);
  return names;
}

/** Makes a tag usable in every template (1.8). The build calls this from its scan of `src/`. */
export function registerComponent(tag: string, component: Component | ComponentDefinition): Component {
  const built = asComponent(component);
  registry.set(tag, built);
  return built;
}

/** The component registered for a tag, `null` when there is none. */
export function registeredComponent(tag: string): Component | null {
  return registry.get(tag) ?? null;
}
