/**
 * The urls a static build writes (8).
 *
 * A server answers a url by looking it up; a static export has to know the urls before any of them is asked.
 * That is the one question the folder convention cannot answer on its own: `src/pages/blog/[slug]` says a page
 * lives there, not how many of them there are. So a folder's `index.server.ts` may export `prerender` beside
 * `load` — the values its own dynamic segments take, or the urls it hands out whole — and this file walks the
 * same table a request would, filling one pattern segment by segment (8).
 *
 * Nothing is bundled and no file is written here: `prerenderUrls` turns a route table into a list of urls, which
 * a static pass renders one at a time and a test can read as plain data. A route whose parameters nothing binds
 * is reported in `skipped` rather than guessed at, because `/blog/undefined` is a page that looks like it worked.
 *
 * Exported as part of `@mote-js/core/server`.
 */

import { MoteError } from '../err-code/index.js';
import {
  buildRouteKey,
  type CompiledRoute,
  compileRoutes,
  matchRoute,
  type RouteRecord,
  type RouteSegmentPattern,
} from '../router/index.js';
import { type LoaderSource, resolveServerModule } from './load.js';

/** A half-built url: what has been bound so far, or the page's url if a list handed one over (8). */
type Branch = {
  readonly params: Readonly<Record<string, string>>;
  readonly url: null | string;
};

export type Prerender = {
  (context: PrerenderContext): Promise<readonly PrerenderItem[] | string> | readonly PrerenderItem[] | string;
};

/** What a prerender function is told about the level that owns it (8). */
export type PrerenderContext = {
  /** The level's path with those values written in, cut short at the first one still missing (8). */
  readonly base: string;
  /** Values the levels above this one have bound, so one list can depend on another (8). */
  readonly params: Readonly<Record<string, string>>;
  /** The entry this level came from, in the shape a loader already sees it (6). */
  readonly route: { readonly id: string; readonly kind: 'layout' | 'page'; readonly path: string };
};

/**
 * One answer of a prerender function (8).
 *
 * Text is either a url — a leading slash means the page's own, and that branch stops here — or the value of the
 * segments this level still has to bind, `hello-world` for one `[slug]` and `2026/renewables` for two. An object
 * names its parameters instead of depending on their order, which is what a list of records reads as. A list
 * built in JavaScript rather than TypeScript can hold nothing as an item, so `null` is admitted and answered
 * with E_PRERENDER_RESULT rather than crashed on.
 */
export type PrerenderItem =
  | null
  | string
  | {
      /** Values for the parameters this level binds, by name. */
      readonly params?: Readonly<Record<string, boolean | number | string>>;
      /** A url, absolute (`/blog/a`) or joined onto the level's `base` (`a`). */
      readonly url?: string;
    };

export type PrerenderOptions = {
  /** A route nothing binds: `skip` (the default) leaves it to a server, `error` stops the build (8). */
  missing?: 'error' | 'skip';
  /** The route table; `prerender` is read from the same modules `loader` names (4, 6). */
  routes?: readonly RouteRecord[];
  /** A table compiled once, for a caller that is about to render all of it (5). */
  table?: CompiledRoute[];
  /** Urls to write whatever the table says: a project's own list, or a feed's archive index (8). */
  urls?: (() => Promise<readonly string[]> | readonly string[]) | readonly string[];
};

export type PrerenderPlan = {
  /** The patterns left out because no `prerender` bound their parameters, spelled as the table spells them (8). */
  readonly skipped: readonly string[];
  /** Every url the export has to answer for, sorted, each once (8). */
  readonly urls: readonly string[];
};

/** One level of the chain an entry renders as, with the module its data and its url list come from (8). */
type Step = {
  readonly id: string;
  readonly kind: 'layout' | 'page';
  readonly path: string;
  readonly segments: readonly RouteSegmentPattern[];
  readonly source: unknown;
};

const START: Branch = { params: {}, url: null };

/** The layout entry that wraps `route` at `depth`, chosen the way a url would choose it: most literals first (4). */
function ancestorAt(table: readonly CompiledRoute[], route: CompiledRoute, depth: number): CompiledRoute | null {
  let best: CompiledRoute | null = null;
  let bestScore = -1;
  for (const other of table) {
    // A shell-only root entry is still the ancestor every chain walks through: it owns the shell level (4).
    if (
      other === route ||
      other.depth !== depth ||
      (other.entry.layout === undefined && other.entry.shell === undefined)
    ) {
      continue;
    }
    if (!other.segments.every((segment, i) => isSubstitutable(route.segments[i]!, segment))) {
      continue;
    }
    const score = other.segments.reduce((count, segment) => (segment.literal === null ? count : count + 1), 0);
    if (score >= bestScore) {
      best = other;
      bestScore = score;
    }
  }
  return best;
}

/**
 * The level's path as far as the values reach (8).
 *
 * A list of slugs is joined onto this, so the cut at the first name nothing bound is what makes `base` usable:
 * for `/blog/[slug]/notes/[id]` with `slug` bound it is `/blog/hello-world/notes`, and the next list finishes
 * the url instead of having to repeat the part above it.
 */
function buildBasePath(segments: readonly RouteSegmentPattern[], params: Readonly<Record<string, string>>): string {
  const out: string[] = [];
  for (const segment of segments) {
    if (segment.name === null) {
      out.push(segment.literal!);
      continue;
    }
    const value = params[segment.name];
    if (value === undefined) {
      break;
    }
    out.push(encodeSegment(value));
  }
  return `/${out.join('/')}`;
}

function buildTextBranch(text: string, branch: Branch, pending: readonly string[], level: Step): Branch {
  const bare = text.trim();
  if (bare === '') {
    throw new MoteError('E_PRERENDER_RESULT', { detail: 'an item is empty text', route: level.id });
  }
  if (/^[a-z][a-z\d+.-]*:\/\//i.test(bare)) {
    throw new MoteError('E_PRERENDER_URL', { detail: `an item of ${level.id} carries an origin`, path: bare });
  }
  // An absolute url is the page's own: the list said where it lives, and the segments below have nothing left to add (8).
  if (bare.startsWith('/')) {
    return { params: branch.params, url: normalizeUrl(bare) };
  }
  const parts = bare.split('/').filter((part) => part !== '');
  if (parts.length > pending.length) {
    throw new MoteError('E_PRERENDER_PARAM', {
      detail: `"${bare}" fills ${parts.length} segments and this level has ${pending.length} left to bind`,
      route: level.id,
    });
  }
  const out: Record<string, string> = { ...branch.params };
  parts.forEach((part, i) => {
    out[pending[i]!] = part;
  });
  return { params: out, url: null };
}

function checkedItems(answer: unknown, where: string): readonly PrerenderItem[] {
  if (typeof answer === 'string') {
    return [answer];
  }
  if (typeof answer === 'object' && answer !== null && Symbol.iterator in answer) {
    return [...(answer as Iterable<PrerenderItem>)];
  }
  throw new MoteError('E_PRERENDER_RESULT', {
    detail: `it returned ${wrongShape(answer)}`,
    route: where,
  });
}

// --- urls -------------------------------------------------------------------------------------------

/** The names a pattern binds, in the order its segments meet them (4). */
function collectParamNames(segments: readonly RouteSegmentPattern[]): string[] {
  return segments.flatMap((segment) => (segment.name === null ? [] : [segment.name]));
}

// --- the walk ---------------------------------------------------------------------------------------

/**
 * The chain one entry renders as, outermost first (4, 8).
 *
 * The same rule `matchRoute` follows — every prefix that has a layout, then this entry — with the prefix taken
 * from the pattern instead of from a url, since there is no url yet. A parent page is not a level: `/blog` and
 * `/blog/[slug]` are siblings, and a list written for one is not a list for the other (4).
 */
function collectSteps(table: readonly CompiledRoute[], route: CompiledRoute): Step[] {
  const out: Step[] = [];
  for (let depth = 0; depth <= route.depth; depth += 1) {
    const isSelf = depth === route.depth;
    const found = isSelf ? route : ancestorAt(table, route, depth);
    if (!found) {
      continue;
    }
    // The shell reaches every chain from the root entry, which is the same place `matchRoute` picks it up (4).
    if (found.entry.shell !== undefined) {
      out.push({
        id: `shell:${buildRouteKey(found.segments)}`,
        kind: 'layout',
        path: found.entry.path,
        segments: found.segments,
        source: found.entry.shellLoader,
      });
    }
    if (found.entry.layout !== undefined) {
      out.push({
        id: `layout:${buildRouteKey(found.segments)}`,
        kind: 'layout',
        path: found.entry.path,
        segments: found.segments,
        source: found.entry.layoutLoader,
      });
    }
    if (isSelf && found.entry.component !== undefined) {
      out.push({
        id: `page:${buildRouteKey(found.segments)}`,
        kind: 'page',
        path: found.entry.path,
        segments: found.segments,
        source: found.entry.loader,
      });
    }
  }
  return out;
}

/**
 * Marks a function as this folder's prerender list (8).
 *
 * Unlike `defineLoader`, nothing needs to recognise the value — the name is what the export is read under — so
 * all this does is type the context and check the answer where it was written rather than several levels later.
 */
export function definePrerender(fn: Prerender): Prerender {
  return (context) => {
    const answer = fn(context);
    return answer instanceof Promise
      ? answer.then((value) => checkedItems(value, context.route.id))
      : checkedItems(answer, context.route.id);
  };
}

/** Text that survives one path segment: a space and a slash are what an author's data carries most (8). */
function encodeSegment(value: string): string {
  return encodeURIComponent(value);
}

/**
 * The branches one level's list opens up (8).
 *
 * A branch whose url is already written is carried whole — an earlier level said where the page is. An open
 * one takes one branch per item the list named, which is what turns a route with two dynamic levels into the
 * product of their lists rather than into the longer one alone.
 */
async function expandLevel(level: Step, list: Prerender, branches: readonly Branch[]): Promise<Branch[]> {
  const next: Branch[] = [];
  for (const branch of branches) {
    if (branch.url !== null) {
      next.push(branch);
      continue;
    }
    // The segments this level introduced and nothing above it answered for: what its list has to fill (8).
    const pending = collectParamNames(level.segments).filter((name) => !(name in branch.params));
    const items = await readItems(
      list,
      {
        base: buildBasePath(level.segments, branch.params),
        params: branch.params,
        route: { id: level.id, kind: level.kind, path: level.path },
      },
      level,
    );
    for (const item of items) {
      next.push(extendBranch(item, branch, pending, level));
    }
  }
  return next;
}

/** The branch one item of a list opens (8). */
function extendBranch(item: PrerenderItem, branch: Branch, pending: readonly string[], level: Step): Branch {
  if (typeof item === 'string') {
    return buildTextBranch(item, branch, pending, level);
  }
  if (item === null || typeof item !== 'object') {
    throw new MoteError('E_PRERENDER_RESULT', {
      detail: `an item is ${typeof item === 'object' ? 'null' : `a ${typeof item}`}`,
      route: level.id,
    });
  }
  const given = item as { params?: unknown; url?: unknown };
  if (given.url !== undefined) {
    if (typeof given.url !== 'string') {
      throw new MoteError('E_PRERENDER_RESULT', { detail: 'an item names a url that is not text', route: level.id });
    }
    return buildTextBranch(given.url, branch, pending, level);
  }
  if (given.params === undefined) {
    throw new MoteError('E_PRERENDER_RESULT', { detail: 'an item names neither a url nor params', route: level.id });
  }
  const record = given.params;
  if (record === null || typeof record !== 'object') {
    throw new MoteError('E_PRERENDER_PARAM', {
      detail: 'an item carries params that is not an object',
      route: level.id,
    });
  }
  const out: Record<string, string> = { ...branch.params };
  for (const [name, value] of Object.entries(record as Record<string, unknown>)) {
    const text = paramText(value);
    if (text === null || text === '') {
      throw new MoteError('E_PRERENDER_PARAM', {
        detail: `"${name}" is filled with something that is not a path segment`,
        route: level.id,
      });
    }
    if (!pending.includes(name)) {
      throw new MoteError('E_PRERENDER_PARAM', {
        detail: `"${name}" is not a parameter this level binds${pending.length > 0 ? `; it has ${pending.join(', ')} left` : ''}`,
        route: level.id,
      });
    }
    out[name] = text;
  }
  return { params: out, url: null };
}

async function extraUrls(source: PrerenderOptions['urls']): Promise<readonly string[]> {
  if (source === undefined) {
    return [];
  }
  const list = typeof source === 'function' ? await source() : source;
  if (!Array.isArray(list)) {
    throw new MoteError('E_PRERENDER_RESULT', {
      detail: 'the `urls` option is neither a list nor a function returning one',
    });
  }
  // `Array.isArray` narrows to `any[]`, which is a worse answer than the option's own type, so the list is
  // read as unknown items and the url text is collected from the ones that are strings (8).
  const urls: string[] = [];
  for (const one of list as readonly unknown[]) {
    if (typeof one !== 'string') {
      throw new MoteError('E_PRERENDER_RESULT', { detail: 'the `urls` option holds something that is not a url' });
    }
    urls.push(one);
  }
  return urls;
}

/** The pattern with every name written in; only called once nothing is left unbound (8). */
function fillPath(segments: readonly RouteSegmentPattern[], params: Readonly<Record<string, string>>): string {
  return `/${segments
    .map((segment) => (segment.name === null ? segment.literal! : encodeSegment(params[segment.name]!)))
    .join('/')}`;
}

/** Whether one pattern can stand where another does in the same chain: the same literal, or the same name (4). */
function isSubstitutable(outer: RouteSegmentPattern, inner: RouteSegmentPattern): boolean {
  return inner.name === null ? inner.literal === outer.literal : inner.name === outer.name;
}

/** A url as the table wants it: rooted, without the slash a folder spells twice (8). */
function normalizeUrl(url: string): string {
  const bare = url.trim().replace(/\/+$/, '') || '/';
  return bare.startsWith('/') ? bare : `/${bare}`;
}

/** The url text a param value can be written as, `null` when it has none (8). */
function paramText(value: unknown): null | string {
  if (typeof value === 'string') {
    return value;
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  return null;
}

/**
 * The urls a route table can be turned into (8).
 *
 * Depth-first over the chain rather than over the folder tree, because the chain is what a url matches: a
 * layout's list binds the parameters its own path introduced, and the page below it binds the rest. An entry
 * whose pattern is fully literal needs no list at all — that is most of a documentation site, which is why
 * `prerender` is optional.
 */
export async function prerenderUrls(options: PrerenderOptions = {}): Promise<PrerenderPlan> {
  const table = options.table ?? compileRoutes(options.routes ?? []);
  const found = new Set<string>();
  const skipped = new Set<string>();
  const isStrict = options.missing === 'error';

  for (const route of table) {
    let branches: Branch[] = [START];
    for (const level of collectSteps(table, route)) {
      const module = await resolveServerModule(level.source as LoaderSource);
      const list = module.prerender;
      if (list === null) {
        continue;
      }
      branches = await expandLevel(level, list, branches);
    }

    for (const branch of branches) {
      const url = settleBranch(route, branch, isStrict, skipped);
      if (url !== null) {
        found.add(url);
      }
    }
  }

  for (const url of await extraUrls(options.urls)) {
    found.add(normalizeUrl(url));
  }
  for (const url of found) {
    if (matchRoute(table, url) === null) {
      throw new MoteError('E_PRERENDER_URL', { detail: 'the route table has nothing for it', path: url });
    }
  }
  return { skipped: [...skipped].sort(), urls: [...found].sort() };
}

/** What a function answered, once its shape is checked; a bare string is the one url it meant (8). */
async function readItems(list: Prerender, context: PrerenderContext, level: Step): Promise<readonly PrerenderItem[]> {
  const answer = await list(context);
  return checkedItems(answer, level.id);
}

/**
 * The url one branch of a route stands for, `null` when it stands for none (8).
 *
 * A branch that never got a url and still has a parameter open is the case `prerender` was written to
 * answer: the route is kept out of the plan, and `missing` decides whether anyone is told about it.
 */
function settleBranch(route: CompiledRoute, branch: Branch, isStrict: boolean, skipped: Set<string>): null | string {
  if (branch.url !== null) {
    return branch.url;
  }
  const left = collectParamNames(route.segments).filter((name) => !(name in branch.params));
  if (left.length === 0) {
    return fillPath(route.segments, branch.params);
  }
  const key = buildRouteKey(route.segments);
  if (isStrict) {
    throw new MoteError('E_PRERENDER_PARAM', {
      detail: `"${left.join('", "')}" is bound by no prerender export${route.entry.file ? ` (${route.entry.file})` : ''}`,
      route: key,
    });
  }
  skipped.add(key);
  return null;
}

/** What an answer that is not a list looks like, in the words the error shows (5). */
function wrongShape(answer: unknown): string {
  if (typeof answer === 'object') {
    return answer === null ? 'null' : 'a value that is not a list';
  }
  return `a ${typeof answer}`;
}
