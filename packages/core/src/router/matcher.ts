/**
 * The matcher: a url to the chain of levels that renders it (4).
 *
 * The route table is a flat list of entries, one per path pattern, each carrying the page for that path
 * and the layout of the folder it came from. The hierarchy is not written down twice: it is the path. The
 * levels a url needs are the layouts of every prefix of it plus the page of the entry that matched, outermost
 * first, which is exactly the nesting `m-outlet` (2.13) draws.
 *
 * Nothing here imports the renderer or the DOM. A level keeps its component as the table wrote it — built,
 * plain, or a function returning a promise — so matching a url costs nothing and a lazy route costs one
 * import instead of a rebuild of the tree.
 *
 * Two things make the chain useful for navigation (5): `id` says which entry a level is, without mentioning
 * what it rendered, so an old chain and a new one can be compared position by position; and `params` says
 * what that position is allowed to see, so a layout above a dynamic segment never learns a value it could
 * not have matched.
 */

import { MoteError } from '../err-code/index.js';

/** A table entry with its pattern split once, so matching does not re-read strings. */
export type CompiledRoute = {
  /** Segment count, the depth this entry sits at. */
  readonly depth: number;
  readonly entry: RouteRecord;
  readonly segments: readonly RouteSegmentPattern[];
};

/** Loose on purpose: `resolveSource` in `routes.ts` is the one place that turns it into a component. */
export type ComponentLike = unknown;

/**
 * What a chain adds to `params` and `url`: one object, or one per level (6).
 *
 * The function form exists because loaded data is per level: spreading a page's loader result into a shared
 * object would hand it to every layout above it too, and those never asked for it.
 */
export type LevelExtras =
  | ((level: RouteLevel) => null | Readonly<Record<string, unknown>> | undefined)
  | Readonly<Record<string, unknown>>;

/** One level of a matched chain: a layout, or the page at the bottom of it (4, 5). */
export type RouteLevel = {
  readonly file?: string;
  /** Which entry this level is, and as what: the identity a navigation compares chains by (5). */
  readonly id: string;
  /** `layout` levels wrap the ones below them; there is one `page` level, last. */
  readonly kind: 'layout' | 'page';
  readonly loader?: unknown;
  /** Parameters bound at this level's depth or above it — what this level may read (4). */
  readonly params: Readonly<Record<string, string>>;
  /** The path pattern it came from. */
  readonly path: string;
  /** The level's data belongs to the server: a client navigation asks for it instead of waiting for a document (8.5). */
  readonly server?: boolean;
  readonly source: RouteSource;
  /** The level's stylesheet, as the table named it (7). */
  readonly style?: string;
};

export type RouteMatch = {
  /** `#top` or the empty string. */
  readonly hash: string;
  readonly levels: readonly RouteLevel[];
  /** Every parameter of the matched entry, the page's view of the url. */
  readonly params: Readonly<Record<string, string>>;
  /** Pathname only, normalised: leading slash, no trailing one. */
  readonly path: string;
  /** `?a=b` or the empty string. */
  readonly query: string;
  readonly route: CompiledRoute;
  /** The url as it was asked for, with query and hash. */
  readonly url: string;
};

export type RouteRecord = {
  /** The page rendered at this path. A folder with only a layout and children may leave it out. */
  readonly component?: RouteSource;
  /** Where the entry came from, for a message an author can act on. */
  readonly file?: string;
  /** The folder's layout, which wraps this path's page and everything below it (4). */
  readonly layout?: RouteSource;
  /** Server data loader of `layout`, which is a different file and a different level (6). */
  readonly layoutLoader?: unknown;
  /** The same for `layout`, which is a different file and a different level (8.5). */
  readonly layoutServer?: boolean;
  /** The layout's own stylesheet, which is a different file and a different level (7). */
  readonly layoutStyle?: string;
  /** Server data loader of the page; the table carries the reference, step 6 runs it (5, 6). */
  readonly loader?: unknown;
  /**
   * Absolute path pattern: `/`, `/blog`, `/blog/[slug]`. The file convention writes brackets, a hand-built
   * table usually prefers `:slug`, and both spellings mean the same segment (4).
   */
  readonly path: string;
  /**
   * The page has a server module, said without naming it (8.5).
   *
   * A client table must not import `index.server.ts` — that is how a database reaches a bundle — yet a
   * navigation still has to know that a level's `data` comes from the server and not from the document that is
   * already open. One boolean is the whole of the secret, and it is the only trace of the file the client
   * never sees.
   */
  readonly server?: boolean;
  /**
   * The site shell above the pages folder: `src/layout.html`, one level over every url in the table (4).
   *
   * A second wrapper that is not a route of its own. The pages root has its `layout.html` too, and the two
   * answer different questions — what the site always is, and what everything under the pages folder is — which
   * is why an author who wants a bare home page has somewhere to put the chrome instead. Only the entry at `/`
   * may name one: depth 0 is the single level every chain passes through.
   */
  readonly shell?: RouteSource;
  /** Server data loader of `shell`, which is a third file and a third level (6). */
  readonly shellLoader?: unknown;
  /** The same for `shell` (8.5). */
  readonly shellServer?: boolean;
  /** The shell's stylesheet, which the build keeps global the way 7.2 keeps the root's (7.2). */
  readonly shellStyle?: string;
  /**
   * The page's stylesheet, root-relative (7).
   *
   * A file name and nothing more: the marker its selectors carry was written by the build (7.1), and by the
   * time a request is being answered the only question left is which sheets belong to this document (7.4).
   */
  readonly style?: string;
};

/** A pattern piece: a written segment, either a literal or one that binds a name (4). */
export type RouteSegmentPattern = {
  /** The literal text, `null` for a dynamic segment. */
  readonly literal: null | string;
  /** The parameter name, `null` for a literal. */
  readonly name: null | string;
};

/**
 * What the table may name as a component (5).
 *
 * The lazy form — a function the router waits for before it touches the document, so a chunk that fails to load
 * leaves the old route on the screen instead of an empty outlet — is deliberately not written into the type: a
 * component's shape belongs to the compiler rather than to the router, so what arrives is probed by
 * `resolveComponent` instead of being sorted out here.
 */
export type RouteSource = ComponentLike;

/**
 * The mark a data request carries: `mote=data` on the page's own url (8.5).
 *
 * A constant and not an option, because two halves have to agree on it: the handler answers the marked url with
 * the same map the document would have carried, and a client navigation asks for it. It is named here because
 * `src/router` is the one module both of them already read — the server may import the client's world, never the
 * other way round (1.10, 6).
 */
const DATA_MARK = 'mote=data';

/**
 * The path params one level of `upTo` segments binds, as its own map (4).
 *
 * They are recorded against the chain-wide map too: a name that one level took from a shorter path and this
 * one reads differently means the chain asks for two pages at once, which no url can answer.
 */
function bindLevelParams(
  params: Record<string, string>,
  parts: readonly string[],
  route: CompiledRoute,
  upTo: number,
): Record<string, string> {
  const bound: Record<string, string> = {};
  for (let i = 0; i < upTo; i += 1) {
    const segment = route.segments[i]!;
    if (segment.name === null) {
      continue;
    }
    const value = parts[i]!;
    const owner = params[segment.name];
    if (owner !== undefined && owner !== value) {
      throw new MoteError('E_ROUTE_PARAM_CONFLICT', {
        detail: `"${segment.name}" is already bound by a shorter path in this chain`,
        file: route.entry.file,
        path: route.entry.path,
      });
    }
    params[segment.name] = value;
    bound[segment.name] = value;
  }
  return bound;
}

/**
 * The props a level is rendered with (4, 5, 6).
 *
 * `params` is the whole visible object and `url` the current location: both are props, so both are signals
 * and a re-navigation that only changes them updates the `{}` reads instead of rebuilding the instance.
 * `data` is named even when nothing was loaded: a template that reads `{data?.rows}` belongs to a level that
 * may or may not have a server script, and an absent name is a ReferenceError rather than an empty list.
 */
export function buildLevelProps(
  level: RouteLevel,
  match: { url: string },
  extra?: LevelExtras,
): Record<string, unknown> {
  const given = typeof extra === 'function' ? extra(level) : extra;
  if (!given) {
    return { data: undefined, params: level.params, url: match.url };
  }
  return { data: undefined, params: level.params, url: match.url, ...given };
}

/**
 * One literal spelling of a pattern, so `[slug]` and `:slug` are the same path (4).
 *
 * Exported because a level's identity is this string with a kind in front of it, and a static export names the
 * level it could not bind while a server names the one whose loader threw (6, 8).
 */
export function buildRouteKey(segments: readonly RouteSegmentPattern[]): string {
  return `/${segments.map((segment) => (segment.name ? `:${segment.name}` : segment.literal)).join('/')}`;
}

/**
 * Splits a path pattern, checking it as it goes (4).
 *
 * `[slug]` is what the file convention writes and `:slug` what a hand-written table reaches for; both are
 * accepted so the table stays readable whichever made it. A segment that is neither a literal nor one of
 * those two is a typo in a path an author believes is valid, so it is an error rather than a literal.
 */
export function compilePath(pattern: string, file?: string): RouteSegmentPattern[] {
  // The declared type is a promise the compiler can only keep for TS callers; the message has to name whatever
  // really arrived, so the value is read through the wider view it can have (4).
  const given: unknown = pattern;
  if (typeof given !== 'string' || !given.startsWith('/')) {
    throw new MoteError('E_ROUTE_PATH', { detail: 'it must start with "/"', file, path: String(given) });
  }
  // `/` is the root entry and owns no segment at all; a trailing slash is the same path written twice, so it
  // is dropped rather than turned into a pattern that matches nothing (4).
  const bare = pattern.replace(/\/+$/, '') || '/';
  const parts = bare === '/' ? [] : bare.split('/').slice(1);
  const out: RouteSegmentPattern[] = [];
  const bound = new Set<string>();
  for (const raw of parts) {
    if (raw === '' || raw === '.' || raw === '..') {
      throw new MoteError('E_ROUTE_PATH', { detail: `segment "${raw}" is not a path piece`, file, path: pattern });
    }
    const dynamic = /^\[(\w+)\]$/.exec(raw) ?? /^:(\w+)$/.exec(raw);
    if (!dynamic) {
      if (/[[\]:*]/.test(raw)) {
        throw new MoteError('E_ROUTE_PATH', {
          detail: `segment "${raw}" is neither a literal nor [name]`,
          file,
          path: pattern,
        });
      }
      out.push({ literal: raw, name: null });
      continue;
    }
    const name = dynamic[1]!;
    if (bound.has(name)) {
      throw new MoteError('E_ROUTE_PARAM_CONFLICT', {
        detail: `"${name}" is bound twice in one pattern`,
        file,
        path: pattern,
      });
    }
    bound.add(name);
    out.push({ literal: null, name });
  }
  return out;
}

/** Compiles a table: patterns split, paths normalised, two entries claiming one path refused (4). */
export function compileRoutes(routes: readonly RouteRecord[]): CompiledRoute[] {
  const seen = new Map<string, RouteRecord>();
  const out: CompiledRoute[] = [];
  for (const entry of routes) {
    if (entry.component === undefined && entry.layout === undefined && entry.shell === undefined) {
      throw new MoteError('E_ROUTE_SOURCE', { file: entry.file, path: entry.path });
    }
    const segments = compilePath(entry.path, entry.file);
    // A shell on a deeper entry looks like a wrapper for that folder, and it is not one: the level is added to
    // every chain, because depth 0 is where the walk starts. Naming it twice would be two shells.
    if (entry.shell !== undefined && segments.length > 0) {
      throw new MoteError('E_ROUTE_SHELL', { file: entry.file, path: entry.path });
    }
    const key = buildRouteKey(segments);
    const earlier = seen.get(key);
    if (earlier) {
      throw new MoteError('E_ROUTE_DUPLICATE', {
        detail: `another entry already claims it${earlier.file ? ` (${earlier.file})` : ''}`,
        file: entry.file,
        path: entry.path,
      });
    }
    seen.set(key, entry);
    out.push({ depth: segments.length, entry, segments });
  }
  return out;
}

function decodePiece(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    // A url that is not encoded at all still has to be matchable: the bytes are the value.
    return value;
  }
}

/**
 * Extras from shared props and a data map keyed by level id (6).
 *
 * A map that exists is a map that wins: every level gets a `data` entry, `undefined` included, so a
 * navigation to a page whose loader returned nothing cannot show the previous page's post.
 */
export function levelExtras(
  props?: Readonly<Record<string, unknown>>,
  data?: null | Readonly<Record<string, unknown>>,
): LevelExtras {
  if (!data) {
    return props ?? {};
  }
  return (level) => ({ ...props, data: data[level.id] });
}

/**
 * The url of a page's data: the same address, marked (8.5).
 *
 * The mark goes before the hash, because a url has one fragment and it belongs at the end of the address.
 */
export function markDataUrl(url: string): string {
  const { hash, pathname, search } = splitUrl(url);
  return `${pathname}${search === '' ? `?${DATA_MARK}` : `${search}&${DATA_MARK}`}${hash}`;
}

/**
 * The chain a url asks for, `null` when the table has nothing for it (4).
 *
 * A page whose folder has a layout is two levels; a page under three layouts is four. The order is the order
 * the interpreters walk them, outermost first, so `depth` in the outlet resolver counts the same nesting.
 */
export function matchRoute(table: readonly CompiledRoute[], url: string): null | RouteMatch {
  const { hash, pathname, search } = splitUrl(url);
  const parts = splitPath(pathname);
  const depth = parts.length;
  const matched = pickAtDepth(table, parts, depth);
  if (!matched) {
    return null;
  }

  const levels: RouteLevel[] = [];
  const params: Record<string, string> = {};
  // Depth 0 is the project's root entry, and its layout wraps every url in the table — which is why the walk
  // starts there and not at the first segment (4).
  for (let at = 0; at <= depth; at += 1) {
    // The deepest level is the entry itself; above it only layouts take part: a parent page does not render
    // around its child, which is why `/blog` and `/blog/[slug]` are siblings (4).
    const route = at === depth ? matched : pickAtDepth(table, parts, at);
    if (!route) {
      continue;
    }
    const frozen = Object.freeze(bindLevelParams(params, parts, route, at));
    // The shell comes from the root entry and rides every chain, including the root's own: it is the one level
    // above the folder convention, which is exactly what `src/layout.html` sits outside of (4).
    if (at === 0 && route.entry.shell !== undefined) {
      levels.push({
        file: route.entry.file,
        id: `shell:${buildRouteKey(route.segments)}`,
        kind: 'layout',
        loader: route.entry.shellLoader,
        params: frozen,
        path: route.entry.path,
        server: route.entry.shellServer === true || undefined,
        source: route.entry.shell,
        style: route.entry.shellStyle,
      });
    }
    if (route.entry.layout !== undefined) {
      levels.push({
        file: route.entry.file,
        id: `layout:${buildRouteKey(route.segments)}`,
        kind: 'layout',
        loader: route.entry.layoutLoader,
        params: frozen,
        path: route.entry.path,
        // The mark and nothing else: a table that carries a real `loader` is the server's own half of one, and
        // a project may hand that same array to a client without meaning it to start asking for data (8.5).
        server: route.entry.layoutServer === true || undefined,
        source: route.entry.layout,
        style: route.entry.layoutStyle,
      });
    }
    if (at === depth && route.entry.component !== undefined) {
      levels.push({
        file: route.entry.file,
        id: `page:${buildRouteKey(route.segments)}`,
        kind: 'page',
        loader: route.entry.loader,
        params: Object.freeze({ ...params }),
        path: route.entry.path,
        server: route.entry.server === true || undefined,
        source: route.entry.component,
        style: route.entry.style,
      });
    }
  }
  if (levels.length === 0) {
    return null;
  }

  return {
    hash,
    levels,
    params: Object.freeze({ ...params }),
    path: `/${parts.join('/')}`,
    query: search,
    route: matched,
    url,
  };
}

/**
 * Which entry matches the first `depth` segments of a url, `null` when none does (4).
 *
 * The most literal pattern wins, and ties fall back to the authored order so a rebuild of the same table
 * matches the same way.
 */
function pickAtDepth(table: readonly CompiledRoute[], parts: readonly string[], depth: number): CompiledRoute | null {
  let best: CompiledRoute | null = null;
  let bestScore = -1;
  for (let rank = table.length - 1; rank >= 0; rank -= 1) {
    const route = table[rank]!;
    if (route.depth !== depth) {
      continue;
    }
    // A named segment takes whatever stands at its place; a literal one has to match the part (5).
    if (!route.segments.every((segment, i) => segment.name !== null || segment.literal === parts[i])) {
      continue;
    }
    const score = specificity(route);
    if (score >= bestScore) {
      best = route;
      bestScore = score;
    }
  }
  return best;
}

/** How many literal segments a pattern has: more literals win when two patterns match one url (4). */
function specificity(route: CompiledRoute): number {
  return route.segments.reduce((count, segment) => (segment.literal === null ? count : count + 1), 0);
}

/** The url's pathname, as segments of decoded text. */
function splitPath(pathname: string): string[] {
  return pathname
    .split('/')
    .filter((piece) => piece !== '')
    .map(decodePiece);
}

/**
 * A url split without a `URL` round trip.
 *
 * A route render gets `/blog/hi?a=1` from a request and a browser hands over the same shape; neither needs
 * an origin, and building one would make a url that already has a scheme come out wrong. An absolute url is
 * accepted too — its origin is dropped, because a route table speaks paths (5).
 */
export function splitUrl(url: string): { hash: string; pathname: string; search: string } {
  let rest = url.replace(/^[a-z][a-z\d+.-]*:\/\/[^/?#]*/i, '');
  let hash = '';
  const at = rest.indexOf('#');
  if (at >= 0) {
    hash = rest.slice(at);
    rest = rest.slice(0, at);
  }
  let search = '';
  const qm = rest.indexOf('?');
  if (qm >= 0) {
    search = rest.slice(qm);
    rest = rest.slice(0, qm);
  }
  const path = rest.startsWith('/') ? rest : `/${rest}`;
  // A trailing slash is the same page: `/blog/` and `/blog` are one entry, not a redirect to invent.
  const pathname = path.length > 1 ? path.replace(/\/+$/, '') : path;
  return { hash, pathname, search };
}

/**
 * A url with the data mark taken off, and whether it carried one (8.5).
 *
 * Left as it was when there is no mark to remove: a query an author percent-encoded has to reach the loader
 * byte for byte, so the rebuild happens only once the mark is really there. Everything the project is told
 * about the request — its url, its path, its query — is the address without the mark, which is what makes the
 * flag the transport's business rather than the page's.
 */
export function unmarkDataUrl(url: string): { data: boolean; url: string } {
  const { hash, pathname, search } = splitUrl(url);
  if (search === '') {
    return { data: false, url };
  }
  const pieces = search.slice(1).split('&');
  const kept = pieces.filter((piece) => piece !== DATA_MARK);
  if (kept.length === pieces.length) {
    return { data: false, url };
  }
  const rest = kept.filter((piece) => piece !== '');
  return { data: true, url: `${pathname}${rest.length > 0 ? `?${rest.join('&')}` : ''}${hash}` };
}

export { DATA_MARK };
