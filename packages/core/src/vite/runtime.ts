/**
 * What a dev server and a build both need before they start (8).
 *
 * Three things, and no opinion about what a page is: the project's root, the plugin list built from the
 * options an author passes, and `vite` itself. The last one is why this file exists — `vite` is an optional
 * peer (1.10), so it can only be reached by a dynamic import, and the two places that need it should say the
 * same thing when it is not installed.
 *
 * The shared project options live here too, so `dev.ts` and `build.ts` cannot drift apart on what `root` or
 * `entry` mean: a page built one way and served another is a build that lies.
 */

import path from 'node:path';

import { MoteError } from '../err-code/index.js';
import { motePlugin } from './index.js';

import type * as vite from 'vite';
import type { InlineConfig, PluginOption } from 'vite';
import type { MotePluginOptions } from './index.js';

/** What both halves of the toolchain are told about a project (8). */
export type AppOptions = {
  /**
   * The client entry the document loads and the build starts from. Default `/src/index.ts`; `false` for a
   * project that answers with markup only — no script tag, no client bundle (5, 8).
   */
  entry?: false | string;
  /** The pages folder, root-relative (5). Default `src/pages`. */
  pages?: string;
  /** Options for `motePlugin`; `root` and `pages` above win unless repeated here (3, 7). */
  plugin?: MotePluginOptions;
  /** Project root. Default `process.cwd()`; a test names the folder it just wrote. */
  root?: string;
};

/** The module a browser loads to bring a served document to life (5). */
const DEFAULT_ENTRY = '/src/index.ts';

let viteModule: null | typeof vite = null;

/** The plugin stack for one project: ours, with the root and the pages folder it was asked for (8). */
export function buildAppPlugins(options: AppOptions): PluginOption[] {
  const root = resolveAppRoot(options);
  const { pages } = options;
  return [motePlugin({ root, ...(pages ? { pages } : {}), ...options.plugin })];
}

/**
 * Whether the dev server should answer this url itself rather than render it (8).
 *
 * Vite's own middlewares run first, so this is a guard for what they hand back: a module request that found no
 * file is a 404 from Vite, not a page the route table owes. An extension in the last segment is how both sides
 * spell "asset", and a route that ends in one is the trade this makes.
 */
export function isModuleRequest(url: string): boolean {
  const pathOnly = url.split('?')[0] ?? url;
  if (pathOnly.startsWith('/@') || pathOnly.startsWith('/__') || pathOnly.startsWith('/\0')) {
    return true;
  }
  if (pathOnly.startsWith('/node_modules/')) {
    return true;
  }
  const last = pathOnly.slice(pathOnly.lastIndexOf('/') + 1);
  return /\.[a-zA-Z][a-zA-Z0-9]*$/.test(last);
}

/**
 * `vite`, loaded the first time a call needs it (8).
 *
 * Static would put the peer in the plugin's own module graph, and importing the plugin is how a linter and a
 * test read a template without a bundler anywhere near them (1.10).
 */
export async function loadVite(): Promise<typeof vite> {
  if (viteModule) {
    return viteModule;
  }
  try {
    viteModule = await import('vite');
  } catch (error) {
    const detail = (error as null | { message?: unknown })?.message;
    throw new MoteError('E_VITE_NOT_INSTALLED', {
      detail: typeof detail === 'string' ? detail : String(error),
    });
  }
  return viteModule;
}

/**
 * Extra config over what the framework sets (8).
 *
 * Plugins append — a project's PostCSS, React-refresh and friends still want to run — and for every other key
 * the project wins: a framework that refuses an author's `server.proxy` has answered for them.
 */
export function mergeConfig(base: InlineConfig, extra: InlineConfig = {}): InlineConfig {
  const out: InlineConfig = { ...base, ...extra };
  const plugins = [...(base.plugins ?? []), ...(extra.plugins ?? [])];
  if (plugins.length > 0) {
    out.plugins = plugins;
  }
  if (base.server || extra.server) {
    out.server = { ...base.server, ...extra.server };
  }
  if (base.build || extra.build) {
    out.build = { ...base.build, ...extra.build };
  }
  return out;
}

export function resolveAppRoot(options: AppOptions): string {
  return path.resolve(options.root ?? process.cwd());
}

/** The file an entry url points at, inside the project root (8). */
export function resolveEntryFile(root: string, entry: string): string {
  return path.join(root, entry.slice(1));
}

/** The entry as a url: a leading slash, posix, the form both a document and a build input take (8). */
export function resolveEntryUrl(options: AppOptions): string | undefined {
  if (options.entry === false) {
    return undefined;
  }
  const entry = options.entry ?? DEFAULT_ENTRY;
  const posix = entry.replaceAll('\\', '/');
  return posix.startsWith('/') ? posix : `/${posix}`;
}

/** A path the author can paste into an editor on any platform (8). */
export function toPosixPath(from: string): string {
  return from.replaceAll('\\', '/');
}

export { DEFAULT_ENTRY };
