/**
 * Rendering a url on the server (5).
 *
 * `renderRoute` is the whole server side of routing: match the url, resolve the chain it names, and draw the
 * outermost layout once with everything else hanging off its `m-outlet`. The renderer needs no idea that a
 * route exists — a single `OutletResolver` answers for every level of the chain, and because one pass walks the
 * whole nesting it also collects the snapshot of every instance in it, which is what makes a hydration the
 * client can attach to rather than a render it has to repeat.
 *
 * Nothing here reads a request or writes a response: step 6 turns this into middleware. The shape stays a
 * function of `(url, table)` so a test, a static build and a server all call the same thing.
 */

import { MoteError } from '../err-code/index.js';
import { renderToString } from '../renderer/index.js';
import { DATA_ELEMENT_ID, encodeLoadData, encodeSnapshot, STATE_ELEMENT_ID } from '../renderer/serialize.js';
import {
  type CompiledRoute,
  compileRoutes,
  levelExtras,
  matchRoute,
  type RouteMatch,
  type RouteRecord,
} from './matcher.js';
import { type ResolvedLevel, type RouteHead, resolveLevels, routeHead } from './routes.js';
import { collectRouteSheets, type RouteSheet } from './styles.js';

import type { Members } from '../renderer/component.js';
import type { OutletContent, OutletResolver } from '../renderer/index.js';
import type { Snapshot } from '../renderer/serialize.js';

export type DocumentInit = {
  /** A script tag for the entry module, the dev server's usual addition (5). */
  readonly bodyAfter?: string;
  readonly bodyBefore?: string;
  /** Markup to place at the end of `<head>`, after the route's own pieces. */
  readonly head?: string;
  readonly lang?: string;
  /** Stylesheet markup for `<head>`, ahead of everything else the route asked for (7.4). */
  readonly styles?: string;
};

export type RenderRouteOptions = {
  /** Author-written HTML comments, off in a production build; hydration anchors follow `hydrate` (2.12). */
  comments?: boolean;
  /**
   * Loaded data by level id, arriving as that level's `data` prop (6).
   *
   * The map is keyed by id rather than by depth, because a chain of layouts is exactly the thing a page's own
   * data must not leak along.
   */
  data?: Readonly<Record<string, unknown>>;
  /** Hydration markers, on by default so the client can attach to the markup (4). */
  hydrate?: boolean;
  /** Props merged into every level of the chain, beside `url` and `params` (5). */
  props?: Members;
  /** The route table, `mote:routes` or one written by hand (4). */
  routes: readonly RouteRecord[];
  /** `false` answers a url the table does not know with a 404 result instead of throwing (5). */
  strict?: boolean;
  /**
   * A table compiled earlier (5). A server rendering many urls compiles once at boot; a hand-written table is
   * compiled here, and the compile is refused if the table is not the one the match was taken against.
   */
  table?: CompiledRoute[];
};

export type RenderRouteResult = {
  /** The loaded data the props were built from, for the `__data__` element (6). */
  readonly data: null | Record<string, unknown>;
  /** What belongs in `<head>`: the page's title first, then the layouts around it (5). */
  readonly head: RouteHead;
  /** The page body: the outermost layout with the chain nested in its outlets. */
  readonly html: string;
  /** The match the render drew, `null` only for a 404 result. */
  readonly match: null | RouteMatch;
  /**
   * The stylesheets the chain owns, outermost layout first (7).
   *
   * Names, not text: reading a file is the caller's job and a different answer in dev, in a build and in a
   * static export (7.4). A server that wants CSS in `<head>` hands this to `renderStyleTags`.
   */
  readonly sheets: readonly RouteSheet[];
  /** State every instance in the chain read, ready for the `__state__` element (4). */
  readonly snapshot: Snapshot;
  /** The JSON text of that snapshot, for a caller that assembles the document itself (4). */
  readonly state: string;
  /** 200 or 404: the answer a handler will put on the wire (6). */
  readonly status: number;
};

const ESCAPED = new Map([
  ['"', '&quot;'],
  ['&', '&amp;'],
  ['<', '&lt;'],
  ['>', '&gt;'],
]);

/**
 * The resolver one route render answers through (2.13).
 *
 * `depth` counts the outlets the walk is nested in, which is the same nesting the chain is written in, so the
 * level below the one being drawn is always `depth + 1`. No `onMount` is given: the server has no instances to
 * hand back, and the client-side collector in `navigator.ts` is the only caller that needs it.
 */
function buildOutlet(levels: readonly ResolvedLevel[]): OutletResolver {
  return ({ depth }): null | OutletContent => {
    const next = levels[depth + 1];
    if (!next) {
      return null;
    }
    return { component: next.component, props: next.props };
  };
}

/** The element `router.start` reads loaded data from, beside the snapshot (6). */
function dataElement(result: RenderRouteResult): string {
  if (!result.data) {
    return '';
  }
  return `<script type="application/json" id="${DATA_ELEMENT_ID}">${encodeLoadData(result.data)}</script>`;
}

function escapeAttr(text: string): string {
  return text.replaceAll(/[&<>"]/g, (ch) => ESCAPED.get(ch) ?? ch);
}

function escapeText(text: string): string {
  return text.replaceAll(/[&<>]/g, (ch) => ESCAPED.get(ch) ?? ch);
}

/**
 * One `<title>` per document (5).
 *
 * Both a component's `head` and the shell's markup may name a title, and a second one is invalid HTML rather
 * than an override: the pieces arrive already ordered by precedence, so everything after the first is dropped.
 * The text is cut tag and all, which is why the walk is over pieces and not over the joined head — a caller's
 * markup is never rewritten beyond its own title.
 */
function keepFirstTitle(pieces: readonly string[]): string[] {
  let hasSeen = false;
  return pieces.map((piece) =>
    piece.replaceAll(/<title[^>]*>[\s\S]*?<\/title>/gi, (match) => {
      if (hasSeen) {
        return '';
      }
      hasSeen = true;
      return match;
    }),
  );
}

/**
 * A complete document for a url (5).
 *
 * Deliberately small: the shell — lang, charset, the stylesheets the chain owns, the title, the body, the two
 * script elements the client reads on start — is all a static build and a dev server agree on. A project that
 * wants more in `<head>` (preload hints of step 9) composes its own document around `renderRoute`.
 */
export function renderDocument(result: RenderRouteResult, init: DocumentInit = {}): string {
  const { html, title } = result.head;
  // Pieces in precedence order: a page names its title before the shell does, so the first `<title>` wins.
  const head = keepFirstTitle([
    '<meta charset="utf-8">',
    // Styles before the route's markup: a cascade reads the document in order, and `<head>` is no exception (7.4).
    init.styles ?? '',
    html,
    title === null ? '' : `<title>${escapeText(title)}</title>`,
    init.head ?? '',
  ])
    .filter((piece) => piece !== '')
    .join('\n');
  const body = [init.bodyBefore ?? '', result.html, stateElement(result), dataElement(result)].filter(
    (piece) => piece !== '',
  );
  return [
    '<!doctype html>',
    `<html lang="${escapeAttr(init.lang ?? 'en')}">`,
    '<head>',
    head,
    '</head>',
    '<body>',
    ...body,
    init.bodyAfter ?? '',
    '</body>',
    '</html>',
    '',
  ]
    .filter((line) => line !== '')
    .join('\n');
}

/** A url rendered, or refused: the two shapes are one result so a handler never has to guess (5). */
export async function renderRoute(url: string, options: RenderRouteOptions): Promise<RenderRouteResult> {
  const table = options.table ?? compileRoutes(options.routes);
  const match = matchRoute(table, url);
  if (!match) {
    if (options.strict !== false) {
      throw new MoteError('E_ROUTE_NOT_FOUND', { path: url });
    }
    return {
      data: null,
      head: { html: '', title: null },
      html: '',
      match: null,
      sheets: [],
      snapshot: [],
      state: encodeSnapshot([]),
      status: 404,
    };
  }

  const levels = await resolveLevels(match.levels, match.url, levelExtras(options.props, options.data));
  const rendered = renderToString(levels[0]!.component, levels[0]!.props, {
    comments: options.comments,
    hydrate: options.hydrate,
    outlet: buildOutlet(levels),
    path: '',
  });

  return {
    data: options.data ? { ...options.data } : null,
    head: routeHead(levels),
    html: rendered.html,
    match,
    sheets: collectRouteSheets(levels),
    snapshot: rendered.snapshot,
    state: encodeSnapshot(rendered.snapshot),
    status: 200,
  };
}

/** The element `mount` reads the snapshot from, kept next to the markup it describes (4). */
function stateElement(result: RenderRouteResult): string {
  return `<script type="application/json" id="${STATE_ELEMENT_ID}">${result.state}</script>`;
}
