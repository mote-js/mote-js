/**
 * The server entry: `@mote-js/core/server` (6).
 *
 * Five files, in the order a request meets them:
 *
 * - `middleware.ts` — `defineMiddleware` and the chain every request runs through before a page is decided;
 * - `load.ts` — `defineLoader`, and the reading of a route's `index.server.ts` whatever shape the table named it
 *   in; a loader answers with data, or with a `Response` that ends the request;
 * - `handler.ts` — `createHandler`, which puts those two in front of `renderRoute` and turns the result into a
 *   response, cookies included;
 * - `prerender.ts` — the urls a static build writes, read out of the same route modules `load` came from (8);
 * - `node.ts` — the socket on the other side of that response: `node:http` streams made into a `Request` and
 *   back out again (8), for a host that speaks streams rather than fetch, and the built folder a request may be
 *   answered from before the handler is asked (8);
 * - `cookies.ts` — the one cookie view a middleware and a loader share, and the `Set-Cookie` texts it collects.
 *
 * This is the only entry that may import `router`: the server side is the top of the graph (1.10). Everything
 * exported here is server code by construction — a project's client module graph never reaches it, which is what
 * keeps a database import inside `index.server.ts` out of the bundle (5). `node.ts` is the one file here that
 * imports `node:http`, so a runtime without it (an edge worker) takes the entry without that module.
 */

// The payload the document carries, re-exported for a project that assembles its own shell (4, 6).
export { DATA_ELEMENT_ID, decodeLoadData, encodeLoadData, renderDataScript } from '../renderer/serialize.js';
export { createCookieJar, parseCookies, serializeCookie } from './cookies.js';
export { createHandler } from './handler.js';
export {
  defineLoader,
  isLoader,
  isResponse,
  redirect,
  resolveServerModule,
  runLoader,
} from './load.js';
export { defineMiddleware, isMiddleware, normalizeMiddleware, runMiddleware } from './middleware.js';
export { createAssetReader, createNodeHandler, sendNodeResponse, serve, toRequest } from './node.js';
// The url list a static export is built from: a route pattern says where pages live, not how many there are (8).
export { definePrerender, prerenderUrls } from './prerender.js';

export type { CookieAttributes, CookieJar, CookieStore } from './cookies.js';
export type { HandlerContext, HandlerOptions, RequestHandler, StyleSource } from './handler.js';
export type { LoadContext, LoadedData, Loader, LoaderSource, LoadResult, ServerModule } from './load.js';
export type { Middleware, MiddlewareContext, MiddlewareResult, MiddlewareSource, Next } from './middleware.js';
export type { AssetReader, ServeOptions, ServerHandle } from './node.js';
export type { Prerender, PrerenderContext, PrerenderItem, PrerenderOptions, PrerenderPlan } from './prerender.js';
