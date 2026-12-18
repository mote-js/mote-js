/**
 * The request handler: a `Request` in, a `Response` out (6).
 *
 * One function, in the shape every runtime already agrees on — Node's `fetch`, a worker's fetch handler, a
 * test that builds a request by hand. Nothing here opens a socket or names a framework: step 8 puts this behind
 * `node:http`, and a project that runs Express or Hono mounts it as just another route
 * (`app.all('*', (c) => handler(c.req.raw))`).
 *
 * A request travels in four steps: match the url, run the middleware chain, run the loaders of the matched
 * levels, draw the chain. Both a middleware and a loader end the request the same way, by producing a
 * `Response` — returned or thrown — which is why there is no separate vocabulary for a redirect, a 401 and a
 * 404: they are responses.
 *
 * Whatever a chain loaded is written into the document beside the state snapshot, so the browser gets the
 * answer instead of the question, and `router.start` reads the same element back (5, 6). A client navigation
 * that needs that map without a new document asks the same url with `?mote=data` on it: the flag is taken off
 * before the url means anything to the project, and the loaders run exactly as they would for the page (8.5).
 * Cookies written anywhere along the way go out on every answer, including the ones that never reached a
 * render: a session a loader started and a redirect then threw away is still a session the browser has to
 * receive.
 */

import { encodeLoadData } from '../renderer/serialize.js';
import {
  type CompiledRoute,
  compileRoutes,
  type DocumentInit,
  matchRoute,
  type RenderRouteResult,
  type RouteLevel,
  type RouteMatch,
  type RouteRecord,
  type RouteSheet,
  renderDocument,
  renderRoute,
  splitUrl,
  unmarkDataUrl,
} from '../router/index.js';
import { type CookieJar, type CookieStore, createCookieJar } from './cookies.js';
import {
  isResponse,
  type LoadContext,
  type LoadedData,
  type LoaderSource,
  resolveServerModule,
  runLoader,
  type ServerModule,
} from './load.js';
import {
  type Middleware,
  type MiddlewareContext,
  type MiddlewareSource,
  normalizeMiddleware,
  runMiddleware,
} from './middleware.js';

/** What a `notFound` or `onError` hook is told about the request it is answering for (6). */
export type HandlerContext = {
  readonly cookies: CookieStore;
  readonly headers: Headers;
  /** `null` when the table has nothing for the url (5). */
  readonly match: null | RouteMatch;
  readonly method: string;
  readonly params: Readonly<Record<string, string>>;
  readonly path: string;
  readonly request: Request;
  readonly url: string;
};

export type HandlerOptions = {
  readonly bodyBefore?: string;
  /** Author-written comments, off in a production build (2.12). */
  comments?: boolean;
  /** The client entry the document loads; left out, the answer is markup with no script (5). */
  entry?: string;
  /** Markup at the end of `<head>`, after the route's own pieces (5, 7). */
  head?: string;
  /** Hydration markers, on by default: a handler answers a browser that will run the same chain (4). */
  hydrate?: boolean;
  readonly lang?: string;
  /** Middleware every request runs through, before any guard of the matched chain (6). */
  middleware?: MiddlewareSource | readonly MiddlewareSource[];
  /** The answer for a url the table does not know; a plain 404 by default (6). */
  notFound?: (context: HandlerContext) => Promise<Response> | Response;
  /** The answer for anything that threw on the way; a plain 500 by default (6). */
  onError?: (error: unknown, context: HandlerContext) => Promise<Response> | Response;
  /** The route table; its `loader` fields are what this handler runs (4, 6). */
  routes: readonly RouteRecord[];
  /**
   * The `<head>` markup for the route's stylesheets (7.4).
   *
   * Left out, the document names no stylesheet: the entry module imports them instead, which is what a dev
   * server does and what a project with its own `<link>` tags wants.
   */
  styles?: StyleSource;
  /** A table compiled once at boot instead of per request (5). */
  table?: CompiledRoute[];
};

/** A handler is fetch-shaped on purpose: a function, not a class with a `.listen()` (6). */
export type RequestHandler = (request: Request) => Promise<Response>;

/** One matched level and the server module its `loader` field named (6). */
type Script = {
  readonly level: RouteLevel;
  readonly module: ServerModule;
};

/**
 * What a document gets for its stylesheets (7.4).
 *
 * Markup written once, or a function over the sheets the matched chain owns: the second form is what a
 * critical-CSS collector looks like, because inlining depends on which route is being answered.
 */
export type StyleSource = ((sheets: readonly RouteSheet[]) => Promise<string> | string) | string;

const HTML_TYPE = 'text/html; charset=utf-8';
const JSON_TYPE = 'application/json; charset=utf-8';
const TEXT_TYPE = 'text/plain; charset=utf-8';

/** The document a render arrives in, with the entry the browser is meant to load (5). */
async function buildDocument(result: RenderRouteResult, options: HandlerOptions): Promise<Response> {
  const init: DocumentInit = {
    bodyAfter: options.entry ? `<script type="module" src="${options.entry}"></script>` : undefined,
    bodyBefore: options.bodyBefore,
    head: options.head,
    lang: options.lang,
    styles: await renderStyles(result, options),
  };
  return new Response(renderDocument(result, init), { headers: { 'content-type': HTML_TYPE }, status: result.status });
}

/**
 * The answer to a data request: the map the document would have carried, and nothing else (8.5).
 *
 * The same encoder as the `__data__` element, because a Date and a `Set` survive the trip in one shape only if
 * one module decides what the shape is (6). `no-store` is the point of a request that follows a write: an
 * answer the browser cached would be the page before the form was submitted.
 */
function buildResponse(data: LoadedData): Response {
  return new Response(encodeLoadData(data), {
    headers: { 'cache-control': 'no-store', 'content-type': JSON_TYPE },
    status: 200,
  });
}

/**
 * Builds the handler for a route table (6).
 *
 * The table is compiled once, here: a server answers many requests with one table, and a `routes` array that
 * arrives per request would turn a mistake into a memory leak.
 */
export function createHandler(options: HandlerOptions): RequestHandler {
  const table = options.table ?? compileRoutes(options.routes);
  const global = normalizeMiddleware(options.middleware);

  return async function handle(request: Request): Promise<Response> {
    const jar = createCookieJar(request.headers.get('cookie'));
    // The mark belongs to the transport and not to the page: everything past this line — the match, the
    // middleware's `ctx.url`, a loader's `ctx.query` — sees the address the author wrote (8.5).
    const asked = unmarkDataUrl(request.url);
    const parts = splitUrl(asked.url);
    const url = `${parts.pathname}${parts.search}${parts.hash}`;
    const match = matchRoute(table, url);
    const view: MiddlewareContext = {
      cookies: jar.cookies,
      headers: request.headers,
      method: request.method,
      params: match?.params ?? {},
      path: parts.pathname,
      request,
      url,
    };
    const context: HandlerContext = { ...view, match };
    const scripts: Script[] = [];
    // Route modules are read before the chain runs, because a guard may live in one: an import that fails is
    // the request's error, and a loader still runs only once its level's middleware let the request through.
    for (const level of match?.levels ?? []) {
      scripts.push({ level, module: await resolveServerModule(level.loader as LoaderSource) });
    }
    const chain: Middleware[] = [
      ...global,
      ...scripts.flatMap((entry) =>
        normalizeMiddleware(entry.module.middleware as MiddlewareSource | MiddlewareSource[]),
      ),
    ];

    let response: Response;
    try {
      response = await runMiddleware(chain, view, async () => {
        if (!match) {
          return options.notFound ? await options.notFound(context) : text('Not Found', 404);
        }
        const data: LoadedData = {};
        for (const { level, module } of scripts) {
          if (!module.load) {
            continue;
          }
          const answer = await runLoader(module.load, loadContext(level, match, view));
          if (answer.kind === 'respond') {
            return answer.response;
          }
          if (answer.data !== undefined) {
            data[level.id] = answer.data;
          }
        }
        // The question was about data, so the markup is not what the caller came for: drawing the chain would
        // cost a render whose text gets thrown away (8.5).
        if (asked.data) {
          return buildResponse(data);
        }
        const rendered = await renderRoute(match.url, {
          comments: options.comments,
          data: Object.keys(data).length === 0 ? undefined : data,
          hydrate: options.hydrate,
          routes: options.routes,
          table,
        });
        return await buildDocument(rendered, options);
      });
    } catch (error) {
      // A `Response` that escaped a component or a hook is still an answer; anything else is the project's 500.
      if (isResponse(error)) {
        response = error;
      } else if (options.onError) {
        response = await options.onError(error, context);
      } else {
        response = text('Internal Server Error', 500);
      }
    }
    return withCookies(response, jar);
  };
}

/** The loader's view of the request: what the middleware saw, plus the level it answers for (6). */
function loadContext(level: RouteLevel, match: RouteMatch, view: MiddlewareContext): LoadContext {
  const parts = splitUrl(match.url);
  return {
    ...view,
    params: level.params,
    path: parts.pathname,
    query: new URLSearchParams(parts.search.replace(/^\?/, '')),
    route: { id: level.id, kind: level.kind, path: level.path },
    url: match.url,
  };
}

/** The route's sheets turned into `<head>` markup, which is what step 7's collector is for (7.4). */
async function renderStyles(result: RenderRouteResult, options: HandlerOptions): Promise<string | undefined> {
  const source = options.styles;
  if (source === undefined) {
    return undefined;
  }
  return typeof source === 'string' ? source : await source(result.sheets);
}

function text(body: string, status: number): Response {
  return new Response(body, { headers: { 'content-type': TEXT_TYPE }, status });
}

/**
 * The cookies written during the request, added to whatever the answer already carries (6).
 *
 * `append` rather than `set`, because two loaders may write two cookies and a middleware may have written the
 * session itself; a response that already names one of them keeps its own text beside ours.
 */
function withCookies(response: Response, jar: CookieJar): Response {
  if (!jar.dirty) {
    return response;
  }
  const headers = new Headers(response.headers);
  for (const line of jar.headers()) {
    headers.append('set-cookie', line);
  }
  return new Response(response.body, { headers, status: response.status, statusText: response.statusText });
}
