/**
 * The router: a url to a chain of components, and a chain from one url to the next (5).
 *
 * Four pieces, and the order they are read in is the order a request travels:
 *
 * - `matcher.ts` answers what a url *means* — a list of levels, layouts outermost first, no component built and
 *   no DOM touched;
 * - `routes.ts` owns the table itself: the file convention of 4 turned into entries, entries turned into the
 *   `mote:routes` source a build serves, and a level's two modules turned into one component;
 * - `server.ts` draws a match once, outlets and all, and hands back the markup, the snapshot and the head;
 * - `styles.ts` names the stylesheets a chain owns and writes the tags for them (7) — reading a file is the
 *   build's and the server's business, not the router's;
 * - `navigator.ts` moves a live document from one match to the next, keeping every level whose entry did not
 *   change, writing new params into it as props instead of rebuilding it, and asking the server for the data of
 *   the levels that moved — the same door a form write goes through (5, 8.5).
 *
 * The renderer is asked for two things and knows nothing else about routing: a resolver that fills each
 * `m-outlet` and a handler for each `<a m-link>` click (2.13). That is why this module may import `renderer`
 * while the reverse stays forbidden (1.10).
 */

// The dev glue of the generated table: a page edit that costs the document nothing (8).
export { hotRoutes } from './hmr.js';
export {
  buildLevelProps,
  buildRouteKey,
  compilePath,
  compileRoutes,
  DATA_MARK,
  levelExtras,
  markDataUrl,
  matchRoute,
  splitUrl,
  unmarkDataUrl,
} from './matcher.js';
export { createRouter, mutate, navigate, readCurrentRouter } from './navigator.js';
export {
  assertOutlets,
  collectRouteFiles,
  generateRoutesModule,
  resolveComponent,
  resolveLevels,
  routeComponent,
  routeHead,
} from './routes.js';
export { renderDocument, renderRoute } from './server.js';
// Styles (7): what a chain owns and how a server writes it into `<head>`. Scoping itself is a build question
// and lives in `src/vite`; nothing here reads a stylesheet.
export { collectRouteSheets, inlineCss, renderStyleTags } from './styles.js';

export type {
  CompiledRoute,
  ComponentLike,
  LevelExtras,
  RouteLevel,
  RouteMatch,
  RouteRecord,
  RouteSegmentPattern,
  RouteSource,
} from './matcher.js';
export type {
  HotOptions,
  MutateBody,
  MutateOptions,
  NavigateOptions,
  Router,
  RouterOptions,
  StartOptions,
} from './navigator.js';
export type {
  ResolvedLevel,
  RouteFileEntry,
  RouteFileOptions,
  RouteHead,
  RouteModules,
  RoutesModuleOptions,
  TemplateModule,
} from './routes.js';
export type { DocumentInit, RenderRouteOptions, RenderRouteResult } from './server.js';
export type { RouteSheet, StyleTag } from './styles.js';
