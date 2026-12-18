/**
 * The loader: the server-side half of a page (5).
 *
 * `index.server.ts` is where a page asks for its data. The file is read by the server build and never by the
 * client one, which is what makes the data arrive before the first byte of markup instead of after a loading
 * spinner: the browser gets the answer, not the question.
 *
 * `defineLoader` exists for two reasons rather than none. It carries the type of the returned data into the
 * project's own code, and it brands the function so the router can tell a loader from the other thing a route
 * entry holds a function under — a module getter (`() => import('./index.server.ts')`). The generated table
 * uses the getter, so a page's server code is only read when its route is reached.
 *
 * A loader may answer with a `Response` instead of data, by returning one or by throwing it. That is the whole
 * redirect and 404 story: `throw new Response(null, { status: 302, headers: { location } })` leaves the handler
 * with nothing to render, and the cookies the loader wrote still travel with the answer.
 */

import { MoteError } from '../err-code/index.js';

import type { CookieStore } from './cookies.js';
import type { Prerender } from './prerender.js';

/** What a loader may read about the request (5). */
export type LoadContext = {
  readonly cookies: CookieStore;
  readonly headers: Headers;
  readonly method: string;
  /** Parameters bound at this level's depth or above it — the same view the level's template has (4). */
  readonly params: Readonly<Record<string, string>>;
  readonly path: string;
  /** The query string, decoded and multi-valued: `query.get('page')`, `query.getAll('tag')`. */
  readonly query: URLSearchParams;
  readonly request: Request;
  /** The entry this level came from, so one loader can serve a folder of paths. */
  readonly route: { readonly id: string; readonly kind: 'layout' | 'page'; readonly path: string };
  /** `pathname + search + hash`, the url the router matched. */
  readonly url: string;
};

/** Data a page is rendered with: JSON-ish at the top level, and the carrier below handles the rest. */
export type LoadedData = Record<string, unknown>;

/**
 * A page's loader: the request's context in, the level's answer out (5).
 *
 * The answer is widened on purpose. A project names its own data shape at `defineLoader`, which is where that
 * shape gets checked; whatever reads a loader back through the table only ever sees what any loader may return.
 */
export type Loader = {
  (context: LoadContext): LoadResult | Promise<LoadResult>;
  /** Set by `defineLoader`, and the only thing that tells a loader from a module getter. */
  readonly __moteLoader: true;
};

/**
 * Anything a route entry's `loader` field may hold (4, 6).
 *
 * The object member is a module namespace read without a call: a page writes its loader as `export const load`,
 * as `export default defineLoader(...)`, or as a default object holding both — the three shapes `fromModule`
 * looks through.
 */
export type LoaderSource =
  | (() => unknown)
  | Loader
  | null
  | undefined
  | { default?: unknown; load?: unknown; middleware?: unknown; prerender?: unknown };

/**
 * A loader's answer: data for the level, a `Response` to answer with instead, or nothing at all.
 *
 * The last case is what `void` is for — a loader that only writes to the context it was handed is a function
 * whose inferred return type is `void`, and refusing it would push every project into `return undefined`.
 */
// eslint-disable-next-line @typescript-eslint/no-invalid-void-type -- a loader may answer with nothing.
export type LoadResult = LoadedData | null | readonly unknown[] | Response | undefined | void;

/**
 * The server module of one route folder: its loader, its middleware, its prerender list (5).
 *
 * `index.server.ts` exports `load` and may export `middleware` and `prerender`; the generated table hands over
 * a getter for the file rather than the file, so none of the three is read until the route is reached. A
 * hand-written table passes the module, or `defineLoader`'s result, straight in.
 */
export type ServerModule = {
  readonly load: Loader | null;
  readonly middleware: unknown;
  /** The folder's own list of urls to pre-render, when it has dynamic segments (8). */
  readonly prerender: null | Prerender;
};

/** The shape check a loader's answer has to pass before it reaches a template. */
export function checkLoadedData(value: unknown, where: string): LoadedData | undefined {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (isResponse(value)) {
    throw new MoteError('E_INTERNAL', { detail: 'a Response reaches the data check', route: where });
  }
  const isPlain =
    typeof value === 'object' && (Object.getPrototypeOf(value) === Object.prototype || Array.isArray(value));
  if (!isPlain) {
    throw new MoteError('E_LOAD_RESULT', {
      detail: `a loader returned ${describe(value)}; it must return an object of data, a Response, or nothing`,
      route: where,
    });
  }
  return value as LoadedData;
}

/**
 * Marks a function as this page's loader (5).
 *
 * The brand is non-enumerable: a module namespace printed by a test or a devtools fold should show the page's
 * code, not a framework field that looks like part of it.
 */
export function defineLoader<D extends LoadedData = LoadedData>(
  fn: (context: LoadContext) => D | null | Promise<D | null | Response | undefined> | Response | undefined,
): Loader {
  const loader = fn as Loader;
  Object.defineProperty(loader, '__moteLoader', { configurable: false, enumerable: false, value: true });
  return loader;
}

function describe(value: unknown): string {
  if (typeof value === 'object' && value !== null) {
    // `Object.create(null)` answers with no constructor at all, and a value that bare still has to be named
    // in the message rather than lost to a property read on nothing.
    const name = (value as { constructor?: { name: string } }).constructor?.name;
    return name && name !== 'Object' ? `a ${name}` : 'a value that is not a plain object';
  }
  if (typeof value === 'function') {
    return 'a function';
  }
  return `a ${typeof value}`;
}

/**
 * A loaded module namespace: `export const load`, or a default export carrying it.
 *
 * The second form covers the two ways a page writes the file: `export default defineLoader(...)` for a page
 * that is only its loader, and a default object for one that imports its loader from a shared module — the same
 * shapes `routeComponent` accepts for a component (5).
 */
function fromModule(value: unknown): ServerModule {
  const named = readMembers(value);
  if (named) {
    return named;
  }
  const fallback = readMembers((value as null | { default?: unknown })?.default);
  if (fallback) {
    return fallback;
  }
  const alone = (value as null | { default?: unknown })?.default;
  return isLoader(alone)
    ? { load: alone, middleware: null, prerender: null }
    : { load: null, middleware: null, prerender: null };
}

/** Whether a value came from `defineLoader`. */
export function isLoader(value: unknown): value is Loader {
  return typeof value === 'function' && (value as { __moteLoader?: unknown }).__moteLoader === true;
}

/** Whether a value is a `Response`, across realms: happy-dom and undici each have their own class. */
export function isResponse(value: unknown): value is Response {
  if (typeof value === 'object' && value !== null) {
    const candidate = value as { arrayBuffer?: unknown; clone?: unknown; headers?: unknown; status?: unknown };
    return (
      typeof candidate.status === 'number' &&
      typeof candidate.headers === 'object' &&
      candidate.headers !== null &&
      typeof candidate.clone === 'function' &&
      typeof candidate.arrayBuffer === 'function'
    );
  }
  return false;
}

function readMembers(value: unknown): null | ServerModule {
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const record = value as { load?: unknown; middleware?: unknown; prerender?: unknown };
  if (record.load === undefined && record.middleware === undefined && record.prerender === undefined) {
    return null;
  }
  const { load } = record;
  if (load !== undefined && load !== null && typeof load !== 'function') {
    throw new MoteError('E_LOAD_SOURCE', { detail: '`load` is exported as something other than a function' });
  }
  const { prerender } = record;
  if (prerender !== undefined && prerender !== null && typeof prerender !== 'function') {
    throw new MoteError('E_PRERENDER_SOURCE', { detail: '`prerender` is exported as something other than a function' });
  }
  return {
    load: (load as Loader | undefined) ?? null,
    middleware: record.middleware ?? null,
    prerender: (prerender as Prerender | undefined) ?? null,
  };
}

/** A redirect a loader or a middleware can throw (6). */
export function redirect(location: string, status = 302): Response {
  return new Response(null, { headers: { location }, status });
}

/** Reads the loader out of whichever shape the entry carried, importing a lazy module if the table named one. */
export async function resolveServerModule(source: LoaderSource): Promise<ServerModule> {
  if (source === null || source === undefined) {
    return { load: null, middleware: null, prerender: null };
  }
  if (isLoader(source)) {
    return { load: source, middleware: null, prerender: null };
  }
  if (typeof source === 'function') {
    return fromModule(await source());
  }
  return fromModule(source);
}

/**
 * Runs one loader and returns the data the level is rendered with (5).
 *
 * A `Response` — returned or thrown — comes back through `respond`, because the handler has to answer with it
 * instead of drawing the page. Everything else must be data: a function or a string is not something a
 * component can read from `props.data`, and the mistake is worth naming where it was made.
 */
export async function runLoader(
  loader: Loader,
  context: LoadContext,
): Promise<{ data: LoadedData | undefined; kind: 'data' } | { kind: 'respond'; response: Response }> {
  let value: unknown;
  try {
    value = await loader(context);
  } catch (error) {
    if (isResponse(error)) {
      return { kind: 'respond', response: error };
    }
    throw error;
  }
  // Both spellings of an answer mean the same thing: throwing reads better in a branch, returning in a tail.
  if (isResponse(value)) {
    return { kind: 'respond', response: value };
  }
  return { data: checkLoadedData(value, context.route.id), kind: 'data' };
}
