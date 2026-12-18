// The package root entry: the whole public API. Modules live as folders under `src/` and are not
// reachable on their own — a consumer sees this file (and the future `exports` subpaths).

// Errors: branch on `err.code`; the class exists for `instanceof` and for your own throws.
export { ERROR_MESSAGES, isMoteError, isMoteErrorCode, MoteError } from './err-code/index.js';
// The renderer (4): one plan read twice — `renderToString` writes markup and a snapshot, `mount` attaches
// bindings to the nodes the server wrote. `defineComponent` is the contract of 3, the registry the optional
// way to declare a tag's component.
export {
  captureState,
  clearComponentRegistry,
  DATA_ELEMENT_ID,
  decodeLoadData,
  decodeSnapshot,
  defineComponent,
  encodeLoadData,
  encodeSnapshot,
  mount,
  registerComponent,
  registeredComponent,
  renderDataScript,
  renderStateScript,
  renderToString,
  STATE_ELEMENT_ID,
} from './renderer/index.js';
// The router (5): a url to a chain of levels, that chain drawn on the server and moved on the client. The
// generated `mote:routes` table imports `routeComponent` from this entry, so it belongs here (4). A navigation
// and a form write both ask the server for the chain's data, which is why `mutate` sits beside `navigate` (8.5).
export {
  collectRouteFiles,
  collectRouteSheets,
  compileRoutes,
  createRouter,
  hotRoutes,
  // Styles of a rendered chain (7): the sheet list and its `<head>` markup. Scoping a file is the build's job
  // (`@mote-js/core/vite`), so nothing here reads CSS.
  inlineCss,
  levelExtras,
  matchRoute,
  mutate,
  navigate,
  readCurrentRouter,
  renderDocument,
  renderRoute,
  renderStyleTags,
  routeComponent,
} from './router/index.js';
export {
  batch,
  computed,
  createScope,
  effect,
  onCleanup,
  signal,
  untrack,
} from './signals/index.js';

export type { MoteErrorCode, MoteErrorDetails } from './err-code/index.js';
export type {
  Component,
  ComponentDefinition,
  Instance,
  Members,
  MountOptions,
  RenderOptions,
  RenderResult,
  Snapshot,
  SnapshotEntry,
  Watcher,
} from './renderer/index.js';
export type {
  HotOptions,
  LevelExtras,
  MutateBody,
  MutateOptions,
  NavigateOptions,
  RenderRouteOptions,
  RenderRouteResult,
  RouteHead,
  RouteLevel,
  RouteMatch,
  RouteRecord,
  Router,
  RouterOptions,
  RouteSheet,
  RouteSource,
  StartOptions,
  StyleTag,
} from './router/index.js';
export type {
  Cleanup,
  Computed,
  Disposable,
  Effect,
  Scope,
  Signal,
} from './signals/index.js';
