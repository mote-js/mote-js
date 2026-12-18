/**
 * The renderer: a component plus its state, turned into markup and then into a live document.
 *
 * Two entry points, one plan behind them (4):
 *
 * - `renderToString` produces markup with hydration markers and the state snapshot the client needs;
 * - `mount` attaches to that markup — it binds the nodes the server wrote instead of rebuilding them,
 *   so the first paint is the server's and the first update is the client's.
 *
 * `defineComponent` and the registry belong to the contract of 3, the snapshot helpers to the `__state__`
 * element of 4. Nothing here imports a bundler: `src/template` is the only thing the renderer reads from
 * the build side, and only for the AST.
 */

export { mount } from './client.js';
export {
  asComponent,
  camelName,
  clearComponentRegistry,
  defineComponent,
  listDeclaredProps,
  registerComponent,
  registeredComponent,
} from './component.js';
export { buildPlan, HYDRATION_ATTR, outletSite, singleRootElement } from './instructions.js';
export { buildChildPath, buildItemPath, buildSiteId, buildStateId, captureState, createInstance } from './scope.js';
export {
  DATA_ELEMENT_ID,
  decodeLoadData,
  decodeSnapshot,
  encodeLoadData,
  encodeSnapshot,
  renderDataScript,
  renderStateScript,
  STATE_ELEMENT_ID,
} from './serialize.js';
export { renderToString } from './server.js';
export { collectEntries, mergeClasses, splitTag, stringify } from './values.js';

export type { MountOptions } from './client.js';
export type { Component, ComponentDefinition, HeadFields, Members, Watcher } from './component.js';
export type {
  Frame,
  Inherit,
  LinkHandler,
  OutletContent,
  OutletResolver,
  OutletSite,
  SlotContent,
  Step,
  TemplatePlan,
} from './instructions.js';
export type { Instance } from './scope.js';
export type { Snapshot, SnapshotEntry } from './serialize.js';
export type { RenderOptions, RenderResult } from './server.js';
export type { AttrEntry, AttrSource, TagSplit } from './values.js';
