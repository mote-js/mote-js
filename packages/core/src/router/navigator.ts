/**
 * The navigator: the chain alive in a document, moved one url at a time (5).
 *
 * The work is a diff of two chains. Each side is the list `matchRoute` produced, and a level is the same
 * level before and after when it came from the same entry in the same role — its `id`. That test deliberately
 * ignores params: `/blog/post-1` and `/blog/post-2` match the same page entry, so the page instance stays
 * where it is and only its `params` prop is written, which is what the fine-grained bindings of 2.1 turn into
 * a few text nodes and a reordered list. Where the ids stop agreeing, that level and everything below it is
 * disposed and rebuilt, and above it the document is not touched at all.
 *
 * Nesting comes from `m-outlet` (2.13), and so does the address: an outlet element's marker id is the instance
 * path its content was rendered under, which is why remounting a deeper level needs nothing but the element.
 *
 * A chain whose levels own server data does not wait for a document to change them: before it draws a navigation
 * the router asks the target url with `?mote=data` on it and merges the answer into the map the document seeded
 * (8.5). A refusal — a static host with no endpoint, an answer that came back as markup — is not a blank page:
 * it says this navigation has no client-side form, and the caller lets the browser load the document instead.
 * A write goes the same way, to the same url: `mutate` posts a form and shows what the answer says (8.5).
 *
 * Everything the router does to the outside world is opt-out: `listen` for popstate, `scroll` for the reset a
 * new page expects.
 */

import { MoteError } from '../err-code/index.js';
import { mount } from '../renderer/client.js';
import {
  captureState,
  HYDRATION_ATTR,
  type Instance,
  type LinkHandler,
  type OutletContent,
  type OutletResolver,
} from '../renderer/index.js';
import { DATA_ELEMENT_ID, decodeLoadData } from '../renderer/serialize.js';
import { batch } from '../signals/index.js';
import {
  type CompiledRoute,
  compileRoutes,
  type LevelExtras,
  levelExtras,
  markDataUrl,
  matchRoute,
  type RouteMatch,
  type RouteRecord,
  splitUrl,
  unmarkDataUrl,
} from './matcher.js';
import { type ResolvedLevel, resolveLevels, routeHead } from './routes.js';

import type { Members } from '../renderer/component.js';
import type { Snapshot } from '../renderer/serialize.js';

/** Where a chain stands once the server was asked about its data: drawn, unreachable, or sent elsewhere (8.5). */
type DataAnswer = { kind: 'moved'; url: string } | { kind: 'none' } | { kind: 'ready' };

/** What a hot replace is allowed to change (8). */
export type HotOptions = {
  /**
   * The table to adopt, the one the rebuilt `mote:routes` module exported.
   *
   * Given is how a page that appeared, disappeared or changed its component reaches the document without the
   * entry module having to be re-imported first — which is exactly what a browser cannot do to a module that
   * already built the router (8).
   */
  routes?: readonly RouteRecord[];
  /** Carry the values of the instances being thrown away. Default on; `false` is a plain restart (8). */
  state?: boolean;
};

/** A level that is mounted right now: what to update, where it lives, and what stops it (5). */
type Live = {
  /** The element holding the level: the container for the first one, an `m-outlet` for the rest. */
  readonly element: Element;
  readonly instance: Instance;
  level: ResolvedLevel;
};

/**
 * What a mutation sends: a form's own object, a prepared query, or a record of fields (8.5).
 *
 * A record becomes `application/x-www-form-urlencoded`, which is what a `<form method="post">` of text inputs
 * sends, so a project's loader reads one shape whichever way the value arrived.
 */
export type MutateBody = FormData | Record<string, boolean | null | number | string | undefined> | URLSearchParams;

export type MutateOptions = {
  /** The request method. Default `POST`. */
  method?: string;
  /**
   * Draw the answer once the write is through. Default on; `false` only takes the data, for a form that wants
   * to clear itself or move the reader somewhere else first (8.5).
   */
  navigate?: boolean;
  /**
   * Trust the answer and nothing else: replace the loaded map rather than add to it (8.5).
   *
   * A write that invalidates a page the chain is still showing — a deleted row — has no answer to overwrite it
   * with, because the loader that used to fill that level now returns nothing at all.
   */
  reset?: boolean;
  /** The `history.state` payload, for the case where the answer is a different page (8.5). */
  state?: unknown;
  /** Where to send it: the address on screen by default, which is what a form with no `action` means (8.5). */
  url?: string;
};

export type NavigateOptions = {
  /**
   * Loaded data for the levels this navigation mounts, keyed by level id (6).
   *
   * Without a map the entries of the one in effect survive for the levels whose params did not change, and a
   * level that moved gets `undefined` rather than the page it replaced.
   */
  data?: Record<string, unknown>;
  /** The `history.state` payload. */
  historyState?: unknown;
  /** Internal: the navigation came *from* the back button, which must not push an entry (5). */
  pop?: boolean;
  /** Extra props for the levels this navigation mounts. */
  props?: Members;
  /** Change the address without adding an entry (a redirect, a filter written into the url). */
  replace?: boolean;
  /** Override the scroll rule for this navigation; `false` keeps the position where it is. */
  scroll?: boolean;
};

export type Router = {
  /**
   * Rebuilds the chain from the modules as they now are, keeping what the page held (8).
   *
   * `false` when there is no chain to replace or the table no longer knows the url — a page the author deleted
   * while standing on it, which is left to the reader's own navigation rather than answered with a blank
   * document. Nothing is written to the address bar: the url did not change.
   */
  hot(options?: HotOptions): Promise<boolean>;
  readonly match: null | RouteMatch;
  /**
   * Sends a form to the route on screen and shows what the answer says, without leaving the client (8.5).
   *
   * `false` when the page cannot be redrawn from here — a host with no data endpoint — so the caller can load
   * the document the way a form without script would. A write that never reached the server, or one the server
   * refused, throws `E_MUTATE_FAILED` rather than answering `false`: a failed save is not a page to draw.
   */
  mutate(body?: MutateBody, options?: MutateOptions): Promise<boolean>;
  /** `false` when the table has nothing for the url: the caller can still let the browser load it (5). */
  navigate(url: string, options?: NavigateOptions): Promise<boolean>;
  /**
   * Re-reads the current chain's data and commits it, leaving the address bar alone (8.5).
   *
   * `false` when there is no chain to refresh or its data did not arrive, which is the caller's cue to reload
   * the document. A chain whose levels the server does not own answers `true` without asking anything.
   */
  refresh(options?: NavigateOptions): Promise<boolean>;
  reload(options?: NavigateOptions): Promise<void>;
  readonly routes: readonly CompiledRoute[];
  start(options?: StartOptions): Promise<void>;
  stop(): void;
  /** The url on screen, before the next navigation commits. */
  readonly url: string;
};

export type RouterOptions = {
  /** Where the chain mounts; `start` can supply it instead (5). */
  container?: Element;
  /**
   * Loaded data by level id, which reaches each level as its `data` prop (6).
   *
   * Rarely written by hand: a server document carries the same map in its `__data__` element, and `start` reads
   * that when the option is empty.
   */
  data?: Record<string, unknown>;
  /**
   * The url of a page's data, built from the url of the page (8.5). Default `?mote=data` on the same address.
   *
   * A project that serves its data from another place — an api gateway, a different origin — says so here; the
   * answer still has to be the map the document would have carried.
   */
  dataUrl?: (url: string) => string;
  /**
   * Ask the server for the data a navigation needs (8.5). Default on.
   *
   * Off is the old client: a chain is drawn from what the document carried and a level with no data renders
   * without one, which is what a table of plain pages wants and nothing else.
   */
  fetch?: boolean;
  /** Follow popstate; `<a m-link>` clicks ride on the same navigation (4). Default on. */
  listen?: boolean;
  /** Props merged into every level, beside `params` and `url` (5). */
  props?: Members;
  /** The route table, `mote:routes` or one written by hand (4). */
  routes: readonly RouteRecord[];
  /** Back to the top when the page changes, not when its params do. Default on. */
  scroll?: boolean;
};

export type StartOptions = {
  container?: Element;
  /** Loaded data by level id; the document's `__data__` element when not given, `false` to read neither (6). */
  data?: false | Record<string, unknown> | string;
  /** Snapshot to restore, the way `mount` takes it (4). */
  state?: false | Snapshot | string;
  /** The url the document shows; the address bar by default. */
  url?: string;
};

/** How many times one click may be handed to another url before the router decides the server is circling (8.5). */
const MAX_HOPS = 5;

/** The router module-level `navigate()` reaches without being handed one (4). */
let active: null | Router = null;

/**
 * The tab's title, taken from the chain (5).
 *
 * A server document already carries one from `renderDocument`; this is for the client-only start and for
 * every navigation after it, where nothing else would ever say what the page is called.
 */
function applyHead(levels: readonly ResolvedLevel[]): void {
  const head = routeHead(levels);
  const document_ = win()?.document ?? null;
  if (head.title !== null && document_ && document_.title !== head.title) {
    document_.title = head.title;
  }
}

/**
 * The request a write turns into (8.5).
 *
 * A `FormData` goes out exactly as it came, because only the browser can name the multipart boundary of its
 * own object; a record is urlencoded, which is the shape a `<form method="post">` of text fields has.
 */
function buildRequest(body: MutateBody | undefined, method: string): RequestInit {
  if (body === undefined) {
    return { method };
  }
  if (body instanceof FormData) {
    return { body, method };
  }
  if (body instanceof URLSearchParams) {
    return { body, method };
  }
  const fields = new URLSearchParams();
  for (const [name, value] of Object.entries(body)) {
    if (value === undefined || value === null) {
      continue;
    }
    fields.set(name, String(value));
  }
  return { body: fields, method };
}

/** The element's children, gone: a disposed level must not leave its markup behind (5). */
function clearChildren(element: Element): void {
  while (element.firstChild) {
    element.removeChild(element.firstChild);
  }
}

/**
 * Creates the navigator for a route table (4).
 *
 * Nothing happens until `start` runs: creating a router must not touch the address bar, because a server
 * render builds one to ask what a url means.
 */
export function createRouter(options: RouterOptions): Router {
  // Replaced by `hot`: the rebuilt table is the one the page on screen has to be matched against now (8).
  let table = compileRoutes(options.routes);
  let live: Live[] = [];
  let current: null | RouteMatch = null;
  let container: Element | null = options.container ?? null;
  /**
   * The loaded data in effect, keyed by level id, and the params each entry was loaded under: the document's
   * `__data__` element seeds both on `start` (6).
   */
  let data: null | Record<string, unknown> = options.data ? { ...options.data } : null;
  let dataOwners = new Map<string, Readonly<Record<string, string>>>();
  /** The query the loaded map answers to: params move per level, a query moves for the whole chain (8.5). */
  let dataQuery = '';
  const toDataUrl = options.dataUrl ?? markDataUrl;
  let isStarted = false;
  let popListener: (() => void) | null = null;

  /** The params a map was taken for: one entry per level of the chain that was loaded (6). */
  function ownersOf(match: RouteMatch): Map<string, Readonly<Record<string, string>>> {
    return new Map(match.levels.map((level) => [level.id, level.params]));
  }

  /** What the levels of one navigation get besides `params` and `url` (5, 6). */
  function extrasFor(navOptions: NavigateOptions, match: RouteMatch): LevelExtras {
    return levelExtras({ ...options.props, ...navOptions.props }, visibleFor(match));
  }

  /**
   * The part of the map this chain may show (6).
   *
   * Loaded data is keyed by level id, and `page:/blog/:slug` is one id for every post: without the params
   * beside it, `/blog/post-1` followed by `/blog/post-2` would name the first post under the second address.
   * A level whose params moved starts empty until its own load runs — the layouts around it keep what they were
   * given, and an id that comes back to the params it was loaded under comes back to its data.
   */
  function visibleFor(match: RouteMatch): null | Record<string, unknown> {
    if (!data) {
      return null;
    }
    const shown: Record<string, unknown> = {};
    for (const level of match.levels) {
      if (!(level.id in data)) {
        continue;
      }
      const had = dataOwners.get(level.id);
      if (had && !isSameParams(had, level.params)) {
        continue;
      }
      shown[level.id] = data[level.id];
    }
    return shown;
  }

  /** Whether any level of the chain takes its data from the server: a table of plain pages never asks (8.5). */
  function hasData(match: RouteMatch): boolean {
    return match.levels.some((level) => level.server === true);
  }

  /**
   * Whether the map in effect could still be the one this chain was loaded under (8.5).
   *
   * Params move per level and the query moves for the whole chain: `/recipes?q=a` to `/recipes?q=b` is the same
   * page by every parameter and a different answer by every loader, so both halves are asked. Once an answer
   * arrived, the levels it covered stop asking — which is how a server module that only guards access and
   * returns no data of its own avoids being fetched on every visit to the page.
   */
  function isStaleFor(match: RouteMatch): boolean {
    for (const level of match.levels) {
      if (level.server !== true) {
        continue;
      }
      if (match.query !== dataQuery) {
        return true;
      }
      const owner = dataOwners.get(level.id);
      if (owner === undefined || !isSameParams(owner, level.params)) {
        return true;
      }
    }
    return false;
  }

  /**
   * The map in effect once a load answered (8.5).
   *
   * Merged rather than replaced: a chain that came out of a document keeps the levels that document carried,
   * and an answer about the page under them has no business blanking the layout above. `shouldReset` is the opposite
   * choice, for a write after which the answer is the only thing to trust.
   */
  function adopt(match: RouteMatch, loaded: Record<string, unknown>, shouldReset = false): void {
    data = shouldReset ? { ...loaded } : { ...data, ...loaded };
    // Owners are added rather than replaced: the levels an answer covered stop asking, and a page the reader
    // comes back to is still the page its data was loaded for (8.5).
    for (const [id, params] of ownersOf(match)) {
      dataOwners.set(id, params);
    }
    dataQuery = match.query;
  }

  /**
   * The data a chain needs, asked of the server with the page's own url (8.5).
   *
   * One request for the whole chain rather than one per level: the handler runs the same loaders a document
   * would, in the same order, and answers with the same map the document would have carried — so a redirect a
   * guard threw is unwrapped by `fetch` itself, and `moved` names the page that finally answered (6).
   *
   * `none` is not a failure to show the reader. It says this navigation has no client-side form and the
   * document should be loaded, which is the right answer on a host that serves files and runs no server at all.
   *
   * `shouldRefetch` is `refresh`'s and a write's: the question there is not whether the map looks stale but what the
   * server says now.
   */
  async function fetchData(match: RouteMatch, shouldRefetch = false): Promise<DataAnswer> {
    if (options.fetch === false || !hasData(match) || (!shouldRefetch && !isStaleFor(match))) {
      return { kind: 'ready' };
    }
    let answer: Response;
    try {
      answer = await send(toDataUrl(match.url));
    } catch {
      return { kind: 'none' };
    }
    // A refused status is the project's own answer — a 404, a guard that ended the request — and the map is not
    // there to be read out of it (6).
    if (!answer.ok) {
      return { kind: 'none' };
    }
    const landed = answer.url === '' ? null : toTableUrl(answer.url);
    if (landed !== null && landed !== toTableUrl(match.url)) {
      return { kind: 'moved', url: landed };
    }
    try {
      adopt(match, decodeLoadData(await answer.text()));
    } catch {
      // Markup where a map was expected: the url answered as a document, so it has no data endpoint (8.5).
      return { kind: 'none' };
    }
    return { kind: 'ready' };
  }

  /**
   * An `<a m-link>` click, answered without waiting for the answer (2.13).
   *
   * Matching is synchronous and loading is not, so the decision to hold the browser's own navigation is taken
   * by the table alone: a url the table does not know is passed through untouched, which is how a link to a
   * route the client never loads still ends up as a real request. A navigation that does not finish — a chunk
   * that would not load, a page whose data did not arrive — ends the same way, by asking for the document.
   */
  const shouldHandleLink: LinkHandler = (href) => {
    const target = resolveHref(href);
    if (target === null || !matchRoute(table, target)) {
      return false;
    }
    void navigateTo(target, {})
      .catch(() => false)
      .then((isDone) => {
        if (!isDone) {
          win()?.location.assign(target);
        }
      });
    return true;
  };

  /**
   * The outlet content of the chain mounted at `base` (2.13).
   *
   * `depth` counts outlets below that mount, so one resolver answers for every level of the layouts it builds
   * and `onMount` is how the instances the renderer started come back to the router. The slot is written at the
   * level's own index rather than appended: an outlet reports its child once the child's subtree is done, which
   * is the deepest level first, and `live` has to be in chain order for the diff in `commit` to mean anything.
   */
  const buildOutlet = (base: number, levels: readonly ResolvedLevel[], fresh: (Live | undefined)[]): OutletResolver => {
    return ({ depth }) => {
      const index = base + depth + 1;
      const next = levels[index];
      if (!next) {
        return null;
      }
      const content: OutletContent = {
        component: next.component,
        onMount(instance: Instance, element: Element): void {
          fresh[index - base - 1] = { element, instance, level: next };
        },
        props: next.props,
      };
      return content;
    };
  };

  /**
   * Mounts the levels from `base` down into `holder`, and returns one handle per level (5).
   *
   * The holder's marker id is the instance path the level was drawn under on the server, which is the only
   * way a client mount and a server render can agree on ids without being told.
   */
  function mountFrom(
    base: number,
    levels: readonly ResolvedLevel[],
    holder: Element,
    state?: false | Snapshot | string,
  ): Live[] {
    const fresh: (Live | undefined)[] = [];
    const head = levels[base]!;
    const instance = mount(holder, head.component, head.props, {
      link: shouldHandleLink,
      outlet: buildOutlet(base, levels, fresh),
      path: holder.getAttribute(HYDRATION_ATTR) ?? '',
      ...(state === undefined ? {} : { state }),
    });
    return [{ element: holder, instance, level: head }, ...fresh.filter((entry): entry is Live => entry !== undefined)];
  }

  /**
   * Writes a navigation's values into the levels that stayed (5).
   *
   * Props are signals (3), so this is the whole update: the bindings that read `params` run, the ones that do
   * not are never touched. `batch` keeps a `{}` that reads two parameters to one re-evaluation.
   */
  function applyProps(levels: readonly ResolvedLevel[]): void {
    batch(() => {
      for (let i = 0; i < live.length && i < levels.length; i += 1) {
        const entry = live[i]!;
        const next = levels[i]!;
        entry.level = next;
        for (const [name, value] of Object.entries(next.props)) {
          entry.instance.setProp(name, value);
        }
      }
    });
  }

  /**
   * The values of the chain as it stands, ready to be handed to the next one (8).
   *
   * Every level is asked rather than only the first: a nested level is its layout's child and would be reached
   * from there anyway, but a chain that was committed in pieces is not guaranteed to be a tree of instances.
   * Repeated ids cost nothing, since the last value of an id is the one `mount` seeds from.
   */
  function captureSnapshot(entries: readonly Live[]): Snapshot {
    const out: Snapshot = [];
    for (const entry of entries) {
      captureState(entry.instance, out);
    }
    return out;
  }

  function commit(match: RouteMatch, levels: ResolvedLevel[], nav: NavigateOptions, state?: Snapshot): void {
    const previous = current;
    let kept = 0;
    while (kept < live.length && kept < levels.length && live[kept]!.level.level.id === levels[kept]!.level.id) {
      kept += 1;
    }
    current = match;

    if (kept === levels.length && kept === live.length) {
      // Same entries, different values: nothing is unmounted, the bindings notice everything else.
      applyProps(levels);
    } else {
      const holder = kept === 0 ? container : (live[kept]?.element ?? null);
      if (!holder) {
        throw new MoteError('E_MOUNT_TARGET', { detail: 'a navigation needs the container the router started with' });
      }
      // Deepest first: an instance disposes its own children, so this is only the order of the reports.
      for (let i = live.length - 1; i >= kept; i -= 1) {
        live[i]!.instance.dispose();
      }
      // The levels below the split lived in this element; their nodes go with them (5).
      clearChildren(holder);
      // `false` rather than nothing: the `__state__` element belongs to the document the reader arrived with,
      // and a page mounted later by a navigation is not that document's hydration — seeded from it, it would
      // take the loaded data of whichever page stood at this instance path before (4, 8.5).
      live =
        kept < levels.length
          ? [...live.slice(0, kept), ...mountFrom(kept, levels, holder, state ?? false)]
          : live.slice(0, kept);
    }

    applyHead(levels);
    settle(previous, match, nav);
  }

  /**
   * The address bar and the scroll position, once the document already says the new page (5).
   *
   * The reset happens when the chain changed shape only: two params of one page are the same page to a reader,
   * who is still looking at the same text, and a back button press must not steal the position the browser was
   * restoring anyway.
   */
  function settle(previous: null | RouteMatch, match: RouteMatch, nav: NavigateOptions): void {
    const view = win();
    writeBar(view, previous, match, nav);
    scrollIntoPlace(view, previous, match, nav);
  }

  /** The address bar: a first render has no entry to go back to, so it replaces the one the browser made (5). */
  function writeBar(view: null | Window, previous: null | RouteMatch, match: RouteMatch, nav: NavigateOptions): void {
    const history = view?.history;
    if (!history || nav.pop || previous?.url === match.url) {
      return;
    }
    const state = nav.historyState ?? null;
    if (nav.replace || previous === null) {
      history.replaceState(state, '', match.url);
      return;
    }
    history.pushState(state, '', match.url);
  }

  /** The reader's place: a chain that kept its shape keeps the position, and a hash on it is a jump (5). */
  function scrollIntoPlace(
    view: null | Window,
    previous: null | RouteMatch,
    match: RouteMatch,
    nav: NavigateOptions,
  ): void {
    const shouldScroll = nav.scroll ?? options.scroll !== false;
    if (!shouldScroll || nav.pop) {
      return;
    }
    const isSame = isSameChain(previous, match);
    if (isSame && match.hash !== '') {
      view?.document.getElementById(decodeURIComponent(match.hash.slice(1)))?.scrollIntoView({ block: 'start' });
      return;
    }
    if (nav.scroll === true || !isSame) {
      view?.scrollTo(0, 0);
    }
  }

  /**
   * The same entries, reached again (5).
   *
   * Params are not part of the question: `/blog/post-1` and `/blog/post-2` name the same levels, so the
   * document kept its shape and the reader keeps their place. A chain that changed length or role is a page
   * the reader has not seen, and that one starts at the top.
   */
  function isSameChain(previous: null | RouteMatch, match: RouteMatch): boolean {
    if (!previous || previous.levels.length !== match.levels.length) {
      return false;
    }
    return previous.levels.every((level, i) => level.id === match.levels[i]!.id);
  }

  /**
   * One navigation, from url to committed chain (5, 8.5).
   *
   * `hop` counts the redirects a data answer has already sent the click along: two routes that guard each
   * other would otherwise be an endless row of requests inside one click, and the browser's own navigation is
   * the answer that stops the walk.
   */
  async function navigateTo(url: string, navOptions: NavigateOptions, hop = 0): Promise<boolean> {
    const match = matchRoute(table, url);
    if (!match) {
      return false;
    }
    // A navigation that brings no map keeps the entries its levels can still claim (6).
    if (navOptions.data) {
      ({ data } = navOptions);
      dataOwners = ownersOf(match);
      dataQuery = match.query;
    } else {
      const answer = await fetchData(match);
      if (answer.kind === 'moved' && hop < MAX_HOPS) {
        // The server sent the request elsewhere, so the address the reader clicked is not the page they get:
        // replacing the entry keeps the back button off the guard that answered (8.5).
        return navigateTo(answer.url, { ...navOptions, pop: false, replace: true }, hop + 1);
      }
      if (answer.kind !== 'ready') {
        return false;
      }
    }
    const levels = await resolveLevels(match.levels, match.url, extrasFor(navOptions, match));
    commit(match, levels, navOptions);
    return true;
  }

  function onPopState(): void {
    const url = readLocationUrl();
    if (url === null) {
      return;
    }
    void navigateTo(url, { pop: true })
      .catch(() => false)
      .then((isDone) => {
        // The bar moved and the chain could not follow it: asking for the document is the only answer that does
        // not leave the reader looking at one page while the address names another (8.5).
        if (!isDone) {
          win()?.location.assign(url);
        }
      });
  }

  const router: Router = {
    async hot(hotOptions: HotOptions = {}): Promise<boolean> {
      if (!isStarted || !container) {
        return false;
      }
      if (hotOptions.routes) {
        table = compileRoutes(hotOptions.routes);
      }
      const url = current?.url ?? readLocationUrl() ?? '/';
      const match = matchRoute(table, url);
      // The page under the reader is gone from the table: the chain stays as it is, and the next navigation
      // finds the table that replaced it (8).
      if (!match) {
        return false;
      }
      // Resolved before anything is thrown away, so a chunk that will not load leaves the page standing.
      const levels = await resolveLevels(match.levels, match.url, extrasFor({}, match));
      // The values first, then the teardown: a hot replace is the same page with new code under it, and the
      // reader has no reason to learn that anything happened (8).
      const state = hotOptions.state === false ? undefined : captureSnapshot(live);
      for (const entry of [...live].reverse()) {
        entry.instance.dispose();
      }
      live = [];
      // `kept` is zero with an empty chain, so `commit` clears the container and mounts the whole of it again.
      commit(match, levels, { replace: true }, state);
      return true;
    },
    get match(): null | RouteMatch {
      return current;
    },

    async mutate(body?: MutateBody, init: MutateOptions = {}): Promise<boolean> {
      const target = init.url ?? current?.url ?? readLocationUrl() ?? '/';
      // The write goes to the marked url, because the answer the reader needs is the map the page would carry
      // after it — and the loader that made the change is the one that gets to say what the page looks like now (6).
      let answer: Response;
      try {
        answer = await send(toDataUrl(target), buildRequest(body, init.method ?? 'POST'));
      } catch (error) {
        throw new MoteError('E_MUTATE_FAILED', { detail: describeReason(error), path: toTableUrl(target) });
      }
      if (!answer.ok) {
        throw new MoteError('E_MUTATE_FAILED', {
          detail: `the server answered the write with ${answer.status}`,
          path: toTableUrl(target),
        });
      }
      const landed = answer.url === '' ? toTableUrl(target) : toTableUrl(answer.url);
      if (landed !== toTableUrl(target)) {
        // The write ended somewhere else — a `redirect()` out of the loader — and there is nothing of ours to
        // draw at the address the form named: follow the server, replacing the entry the form stood on so the
        // back button does not replay it (8.5).
        return navigateTo(landed, { historyState: init.state, replace: true });
      }
      const match = matchRoute(table, landed);
      if (match) {
        try {
          adopt(match, decodeLoadData(await answer.text()), init.reset === true);
        } catch {
          // The answer was a document rather than a map: the project answered the write with a page, and this
          // client cannot show one. The caller loads it (8.5).
          return false;
        }
      }
      if (init.navigate === false) {
        return true;
      }
      return navigateTo(landed, { historyState: init.state, replace: true });
    },

    navigate(url, navOptions = {}) {
      if (!isStarted) {
        throw new MoteError('E_ROUTER_NOT_STARTED', { detail: 'call router.start() before navigating' });
      }
      return navigateTo(url, navOptions);
    },

    async refresh(navOptions: NavigateOptions = {}): Promise<boolean> {
      if (!isStarted || !container) {
        return false;
      }
      const url = current?.url ?? readLocationUrl() ?? '/';
      const match = matchRoute(table, url);
      if (!match) {
        return false;
      }
      const answer = await fetchData(match, true);
      if (answer.kind === 'moved') {
        return navigateTo(answer.url, { replace: true });
      }
      if (answer.kind !== 'ready') {
        return false;
      }
      const levels = await resolveLevels(match.levels, match.url, extrasFor(navOptions, match));
      // The chain the reader is looking at, with the values the server names now: the ids agree, so this writes
      // props instead of rebuilding instances, and nothing is written to the address bar (8.5).
      commit(match, levels, { ...navOptions, replace: true, scroll: false });
      return true;
    },

    async reload(navOptions: NavigateOptions = {}): Promise<void> {
      const url = current?.url ?? readLocationUrl() ?? '/';
      const match = matchRoute(table, url);
      if (!match) {
        return;
      }
      if (navOptions.data) {
        ({ data } = navOptions);
        dataOwners = ownersOf(match);
        dataQuery = match.query;
      } else if ((await fetchData(match, true)).kind !== 'ready') {
        // A reload whose data did not arrive is exactly what the reader asked for: the document, from the
        // server, with the data in it (8.5).
        win()?.location.assign(toTableUrl(url));
        return;
      }
      const levels = await resolveLevels(match.levels, match.url, extrasFor(navOptions, match));
      // Everything is thrown away on purpose: `reload` is the answer to a document that stopped matching its
      // route, and keeping one level of it would keep the disagreement.
      for (const entry of [...live].reverse()) {
        entry.instance.dispose();
      }
      live = [];
      if (container) {
        clearChildren(container);
      }
      commit(match, levels, { ...navOptions, replace: true });
    },
    routes: table,

    async start(startOptions: StartOptions = {}): Promise<void> {
      container = startOptions.container ?? container;
      if (!container) {
        throw new MoteError('E_MOUNT_TARGET', { detail: 'router.start needs the element the route chain belongs in' });
      }
      const url = startOptions.url ?? readLocationUrl() ?? '/';
      const match = matchRoute(table, url);
      if (!match) {
        throw new MoteError('E_ROUTE_NOT_FOUND', { path: url });
      }
      data = readData(startOptions.data ?? options.data, win()?.document ?? null);
      dataOwners = ownersOf(match);
      // The document the reader arrived on *is* the answer about this url, so nothing here asks again (8.5).
      dataQuery = match.query;
      const levels = await resolveLevels(match.levels, match.url, extrasFor({}, match));
      live = mountFrom(0, levels, container, startOptions.state);
      current = match;
      isStarted = true;
      active = router;
      applyHead(levels);
      if (options.listen !== false && popListener === null) {
        popListener = onPopState;
        win()?.addEventListener('popstate', popListener);
      }
    },

    stop(): void {
      if (popListener) {
        win()?.removeEventListener('popstate', popListener);
        popListener = null;
      }
      for (const entry of [...live].reverse()) {
        entry.instance.dispose();
      }
      live = [];
      current = null;
      isStarted = false;
      data = null;
      dataOwners = new Map();
      dataQuery = '';
      if (active === router) {
        active = null;
      }
    },
    get url(): string {
      return current?.url ?? readLocationUrl() ?? '/';
    },
  };

  active = router;
  return router;
}

/** Whatever the transport threw, said in one line a `MoteError` can carry (8.5). */
function describeReason(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Two bindings of one level are the same page only while every parameter says the same thing. */
function isSameParams(a: Readonly<Record<string, string>>, b: Readonly<Record<string, string>>): boolean {
  const names = Object.keys(a);
  return names.length === Object.keys(b).length && names.every((name) => a[name] === b[name]);
}

/**
 * Sends a form to the route on screen (8.5).
 *
 * The module-level twin of `router.mutate`, shaped like `navigate` because a template reaches neither a router
 * nor a promise chain: one handler function is `mutate(new FormData(form))`, and the answer redraws the page
 * the reader is standing on.
 */
export function mutate(body?: MutateBody, options: MutateOptions = {}): Promise<boolean> {
  const router = active;
  if (!router) {
    throw new MoteError('E_ROUTER_NOT_STARTED', { detail: 'mutate() has no router to ask' });
  }
  return router.mutate(body, options);
}

/**
 * Navigates the page's router (4).
 *
 * A project imports this rather than threading the router through every component: the address bar is one
 * thing per document, and a template has no way to name a router it was never given.
 */
export function navigate(url: string, options: NavigateOptions = {}): Promise<boolean> {
  const router = active;
  if (!router) {
    throw new MoteError('E_ROUTER_NOT_STARTED', { detail: 'navigate() has no router to ask' });
  }
  return router.navigate(url, options);
}

/** Which router module-level navigation will use: the last one created or started. */
export function readCurrentRouter(): null | Router {
  return active;
}

/**
 * The loaded data a start begins with: the map given, or the one the document carries (6).
 *
 * The `__data__` element is read the way `mount` reads `__state__`, because a server render and a client start
 * are two halves of one page and neither should have to be told what the other knew.
 */
function readData(
  given: false | Record<string, unknown> | string | undefined,
  document_: Document | null,
): null | Record<string, unknown> {
  if (given !== undefined) {
    if (given === false) {
      return null;
    }
    return typeof given === 'string' ? decodeLoadData(given) : given;
  }
  const text = document_?.getElementById(DATA_ELEMENT_ID)?.textContent;
  return text ? decodeLoadData(text) : null;
}

function readLocationUrl(): null | string {
  const at = win()?.location;
  return at ? `${at.pathname}${at.search}${at.hash}` : null;
}

/**
 * An href against the current address, so `../about` and `/about` reach the same route (5).
 *
 * `null` says the href belongs to another origin: keeping only its path would let a link to another site name
 * a route of this one, so the browser is left to follow it.
 */
function resolveHref(href: string): null | string {
  const at = win()?.location;
  if (!at?.href) {
    return href.startsWith('/') ? href : `/${href}`;
  }
  try {
    const url = new URL(href, at.href);
    if (url.origin !== at.origin) {
      return null;
    }
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return href;
  }
}

/**
 * The router's one network call (8.5).
 *
 * `globalThis.fetch` rather than a captured import: a document has the function the browser brought, a Node
 * test has the one it stubbed, and a host that has neither is told so instead of failing inside a promise.
 */
async function send(url: string, init?: RequestInit): Promise<Response> {
  const call = (globalThis as { fetch?: (input: string, init?: RequestInit) => Promise<Response> }).fetch;
  if (typeof call !== 'function') {
    throw new MoteError('E_MUTATE_FAILED', { detail: 'this host has no fetch to send the form with', path: url });
  }
  return call(url, init);
}

/**
 * The address one url means to the table: path, query and hash, without an origin and without the data mark (8.5).
 *
 * A response names an absolute url, a navigation is handed a relative one, and a redirect a server answered
 * still carries the mark `fetch` put on the request it followed — all three have to be compared as one thing.
 */
function toTableUrl(url: string): string {
  const { hash, pathname, search } = splitUrl(unmarkDataUrl(url).url);
  return `${pathname}${search}${hash}`;
}

function win(): null | (typeof globalThis & Window) {
  return typeof window === 'undefined' ? null : window;
}
