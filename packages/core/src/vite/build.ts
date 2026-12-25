/**
 * The production build: two passes, the manifest that says what they made, and the site written out as files (8).
 *
 * A Mote project ships twice. The client pass bundles `src/index.ts` — the router, the markup, the sheets — and
 * nothing that a folder's `index.server.ts` holds, because the client table never names it (5, 6). The server
 * pass bundles the project's own server module, which is where `createHandler`, the loaders and the renderer
 * live. Two outputs, because two environments run them, and one framework that let a secret into a client chunk
 * would have no way to take it back.
 *
 * A third thing is possible for a project that needs no server at all: `ssg` renders every url the table can be
 * turned into and writes the answer as a file, beside a copy of the client bundle (8). It goes through the same
 * handler rather than a static-only renderer, because a page that differs between a request and an export is a
 * page whose author has to be told, not a page quietly built twice.
 *
 * What the client pass leaves behind is a manifest, and a server that cannot read it can only guess at urls:
 * `assets/index-DgCgVfaL.js` is the name a browser needs, and `src/index.ts` is the name the route table has.
 * So `readManifest` is the part a production server imports, and it answers the three questions a document asks
 * — which script starts the app, which stylesheet a route's own sheet became, what text to inline into
 * `<head>` — out of the build that just ran rather than out of a convention both halves have to remember.
 *
 * `vite` is an optional peer (1.10), which is why the two passes sit behind a dynamic import and the config
 * assembly is its own exported function: a test can read what a build would be told, and the harness is the one
 * place a real bundler runs.
 *
 * Exported as `@mote-js/core/vite`.
 */

import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { MoteError } from '../err-code/index.js';
import { compileRoutes, type RouteRecord, renderStyleTags, splitUrl } from '../router/index.js';
import {
  buildAppPlugins,
  loadVite,
  mergeConfig,
  resolveAppRoot,
  resolveEntryFile,
  resolveEntryUrl,
  toPosixPath,
} from './runtime.js';

import type { InlineConfig } from 'vite';
import type { StyleTag } from '../router/index.js';
import type { HandlerOptions, MiddlewareSource, RequestHandler } from '../server/index.js';
import type { StyleCollector, StyleInput } from './critical.js';
import type { AppOptions } from './runtime.js';

/** What a production server knows about a build because the build wrote it down (8). */
export type AppManifest = {
  /** Url prefix the assets are served under (8). */
  readonly base: string;
  /** What one module file became; empty for a file the build never saw (8). */
  chunk(file: string): ManifestChunk;
  /** Absolute `dist/client` (8). */
  readonly dir: string;
  /** The client entry script, the form `createHandler({ entry })` wants (5, 8). */
  readonly entry: null | string;
  /** Stylesheets the entry pulls in: the globals of 7.2 among them, since a build merges what is imported up front. */
  readonly entryCss: readonly string[];
  /** Text of one emitted asset, read from the bundle (7.4, 8). */
  text(url: string): null | string;
  /** Every url a chain of modules needs, entry first, each one once (8). */
  urls(files: readonly string[]): { css: string[]; js: string[] };
};

export type BuildOptions = AppOptions & {
  /** Url the assets are served under, Vite's own `base` (8). Default `/`. */
  base?: string;
  /** Extra config for the client pass alone. */
  client?: InlineConfig;
  /** Extra Vite config for both passes; its plugins append, its keys win (8). */
  config?: InlineConfig;
  /** Where the output goes, root-relative: `dist/client` and `dist/server` land inside it (8). Default `dist`. */
  outDir?: string;
  /** Extra config for the server pass alone. */
  server?: InlineConfig;
  /**
   * The server module the second pass is entered through (1.1). Default `src/index.server.ts`; `false` for a
   * project that builds markup only — a static export needs no server bundle of its own (8).
   */
  serverEntry?: false | string;
  /**
   * Write the site out as files after the two passes (8).
   *
   * `true` takes the defaults; an object names the folder, the extra urls and the document the export is drawn
   * with. `npm run build --ssg` is this flag; the urls a pattern cannot invent come from a folder's `prerender`
   * export (8).
   */
  ssg?: boolean | SsgOptions;
};

/** What the two `vite.build` calls are told, before either runs (8). */
export type BuildPasses = {
  readonly client: InlineConfig;
  readonly clientDir: string;
  readonly server: InlineConfig | null;
  readonly serverDir: null | string;
};

/** One build, and what a server needs in order to serve it (8). */
export type BuildResult = {
  /** Absolute `dist/client` (8). */
  readonly clientDir: string;
  /** The client manifest, read back from the output rather than kept in memory (8). */
  readonly manifest: AppManifest;
  /** Absolute `dist/public`, `null` when no static export ran (8). */
  readonly publicDir: null | string;
  readonly root: string;
  /** Absolute `dist/server`, `null` when the server pass was turned off (8). */
  readonly serverDir: null | string;
  /** The urls the export wrote; empty without `ssg` (8). */
  readonly urls: readonly string[];
};

/** What one module of the graph became in the bundle (8). */
export type ManifestChunk = {
  /** Stylesheets the module needs, in cascade order (7.4, 8). */
  readonly css: readonly string[];
  /** Scripts the module needs, its own chunk first (8). */
  readonly js: readonly string[];
  /** The module's own emitted file, when it has one: a dynamic css import gets its own url (8). */
  readonly url: null | string;
};

// --- the manifest ----------------------------------------------------------------------------------

/** The shape of Vite's manifest, written down rather than imported: it is a file on disk, not an API (8). */
type RawChunk = {
  assets?: string[];
  css?: string[];
  dynamicImports?: string[];
  file?: string;
  imports?: string[];
  isDynamicEntry?: boolean;
  isEntry?: boolean;
  src?: string;
};

export type ReadManifestOptions = {
  /** Url prefix, the build's `base` (8). Default `/`. */
  base?: string;
  /** The client entry url, so an entry chunk is found by the module the app was started from (8). */
  entry?: string;
};

/**
 * What the static export is told beyond the two passes (8).
 *
 * A file has no middleware chain, no cookies and no status line, so these options are the ones that survive
 * being written down: the document a request would have been answered with, made once instead of per visitor.
 * A route whose parameters nothing binds is left out rather than invented — `skip` is the default, because a
 * site with a search page is still a site worth exporting.
 */
export type SsgOptions = {
  /** Copy `dist/client` into the export so the folder can be deployed alone (8). Default on. */
  assets?: boolean;
  readonly bodyBefore?: string;
  /** Author comments in the markup, off by default — an export is what production answers with (2.12). */
  comments?: boolean;
  /** Extra Vite config for the render pass (8). */
  config?: InlineConfig;
  /** Folder the export lands in, root-relative. Default `<outDir>/public` (8). */
  dir?: string;
  /** Markup at the end of `<head>`, after the route's pieces (5). */
  head?: string;
  /** Hydration anchors, on by default: the export ships the client bundle beside the markup (4). */
  hydrate?: boolean;
  readonly lang?: string;
  /** Middleware every exported request runs through, as in dev (6, 8). */
  middleware?: MiddlewareSource | readonly MiddlewareSource[];
  /** A route nothing binds: `skip` leaves it to a server, `error` stops the build (8). */
  missing?: 'error' | 'skip';
  /** The answer for a url the table has nothing for; the handler's plain 404 by default (6). */
  notFound?: HandlerOptions['notFound'];
  /** What a throw in a loader or a middleware answers with; the handler's plain 500 by default (6). */
  onError?: HandlerOptions['onError'];
  /** Origin a request is built with, so a loader that names an absolute url sees the site's own (8). */
  origin?: string;
  /** Put the route's sheets in `<head>` from the manifest (7.4). Default on (8). */
  styles?: boolean;
  /** Urls to write whatever the route table names (8). */
  urls?: (() => Promise<readonly string[]> | readonly string[]) | readonly string[];
};

/** One static export: the folder it wrote and the urls inside it (8). */
export type SsgResult = {
  /** Absolute `dist/public` (8). */
  readonly dir: string;
  /** Route patterns left to a server because no `prerender` bound their parameters (8). */
  readonly skipped: readonly string[];
  /** The urls that became files, sorted (8). */
  readonly urls: readonly string[];
};

const CSS_FILE = /\.css$/;

/** The origin an exported request is built with, when the author names none (8). */
const DEFAULT_ORIGIN = 'http://localhost';

/** The folder both bundles land in, root-relative (8). */
const DEFAULT_OUT_DIR = 'dist';

/** The module a project's server is entered through (1.1). */
const DEFAULT_SERVER_ENTRY = 'src/index.server.ts';

/** The characters markup cannot carry literally, and the entity each becomes (8). */
const ESCAPED = new Map([
  ['"', '&quot;'],
  ['&', '&amp;'],
  ['<', '&lt;'],
  ['>', '&gt;'],
]);

const HTML_FILE = /\.html?$/i;

const JS_FILE = /\.[cm]?js$/;

/**
 * A project's build, run to the end (8).
 *
 * Client first: the server bundle is the one that reads the manifest, so the pass that writes it has to be
 * over before the second one starts, and a build that interleaved them would leave a server pointing at names
 * a later pass could still rewrite.
 */
export async function buildApp(options: BuildOptions = {}): Promise<BuildResult> {
  const vite = await loadVite();
  const root = resolveAppRoot(options);
  const passes = buildConfigs(options);
  await vite.build(passes.client);
  if (passes.server) {
    await vite.build(passes.server);
  }
  // Last, because it reads the manifest the first pass wrote and the pages are drawn from the sheets named in it (8).
  const site = resolveSsg(options) === null ? null : await prerenderApp(options);
  return {
    clientDir: passes.clientDir,
    manifest: readManifest(passes.clientDir, { base: options.base ?? '/', entry: resolveEntryUrl(options) }),
    publicDir: site?.dir ?? null,
    root,
    serverDir: passes.serverDir,
    urls: site?.urls ?? [],
  };
}

/**
 * The two configs a project's build runs (8).
 *
 * Exported on its own because assembling them is the half of a build that can be checked without a bundler: what
 * `buildApp` adds on top of these is the call itself and one read of the file it wrote.
 */
export function buildConfigs(options: BuildOptions = {}): BuildPasses {
  const root = resolveAppRoot(options);
  const out = buildOut(options, root);
  const clientDir = path.join(out, 'client');
  const base: InlineConfig = {
    // The framework owns the stack: the document is ours to write in every environment, and a build that
    // expected an `index.html` at the root would look for a file the route table already describes (8).
    appType: 'custom',
    configFile: false,
    root,
    ...(options.base ? { base: options.base } : {}),
  };

  const entry = resolveEntryUrl(options);
  // `outDir` is ours unless the project names one, and `emptyOutDir` stays Vite's own rule about writing
  // outside the root: a build that emptied a folder the author pointed at by accident is a lost afternoon (8).
  const client = mergeConfig(
    mergeConfig(
      {
        ...base,
        build: {
          copyPublicDir: true,
          // The manifest is what the server reads back, so a build that skipped it has a server that links
          // `/src/index.ts` — a file that only a dev server ever had (8).
          manifest: true,
          outDir: clientDir,
          // Vite 8 renamed these options to `rolldownOptions` and left `rollupOptions` as a live alias; Vite
          // 5–7 know no other name, and `vite: >=5` is the promise this module keeps (8).
          // eslint-disable-next-line @typescript-eslint/no-deprecated -- the alias is the portable spelling.
          ...(entry ? { rollupOptions: { input: resolveEntryFile(root, entry) } } : {}),
        },
        // One plugin instance per pass: it caches the resolved config, the scope index and the compile cache of
        // the run it was built for, and a shared one would carry the client's answers into the server bundle (8).
        plugins: buildAppPlugins(options),
      },
      options.config ?? {},
    ),
    options.client ?? {},
  );

  const serverEntry = resolveServerEntry(options, root);
  const server =
    serverEntry === null
      ? null
      : mergeConfig(
          mergeConfig(
            {
              ...base,
              build: {
                // `public/` belongs to the browser; a server bundle that copied it would ship it twice (8).
                copyPublicDir: false,
                outDir: path.join(out, 'server'),
                // The same alias as on the client pass: one bundler key for both runs, whatever the host's Vite calls it (8).
                // eslint-disable-next-line @typescript-eslint/no-deprecated -- the alias is the portable spelling.
                rollupOptions: { output: { entryFileNames: 'index.js' } },
                ssr: serverEntry,
                ssrEmitAssets: true,
              },
              plugins: buildAppPlugins(options),
            },
            options.config ?? {},
          ),
          options.server ?? {},
        );

  return {
    client,
    clientDir: resolveOutDir(client, root, clientDir),
    server,
    serverDir: server === null ? null : resolveOutDir(server, root, path.join(out, 'server')),
  };
}

/** The folder both passes land in, with the trailing separator an author may have typed (8). */
function buildOut(options: BuildOptions, root: string): string {
  return path.resolve(root, (options.outDir ?? DEFAULT_OUT_DIR).replace(/[\\/]+$/, ''));
}

/**
 * The `<head>` markup of a built document: the entry's sheet inlined, the route's own sheet linked (7.4, 8).
 *
 * This is the production answer to the dev collector, and the difference is only where the text comes from — a
 * build has already run the project's PostCSS, so inlining from the bundle is what makes a first paint and a
 * linked copy agree (7.3). A sheet the build folded into the entry chunk gets no second tag: the entry's
 * stylesheet carries it, and two links to one file is a cascade with two orders.
 */
export function buildStyles(manifest: AppManifest, options: { inline?: boolean } = {}): StyleCollector {
  const shouldInlineEntry = options.inline !== false;
  const tags = (sheets: readonly StyleInput[]): StyleTag[] => {
    const out: StyleTag[] = [];
    const seen = new Set<string>();
    const add = (file: string, url: string, css: null | string, isInline: boolean): void => {
      if (seen.has(url)) {
        return;
      }
      seen.add(url);
      out.push({ css, file, inline: isInline, url });
    };
    for (const url of manifest.entryCss) {
      add(url, url, shouldInlineEntry ? manifest.text(url) : null, shouldInlineEntry);
    }
    for (const sheet of sheets) {
      const file = typeof sheet === 'string' ? sheet : sheet.file;
      const isCritical = typeof sheet === 'object' && 'critical' in sheet ? sheet.critical : false;
      const own = manifest.chunk(file);
      // A chunk of its own drags its sheets along with it; a chunk without one is either css that stands on
      // its own, or a page that emitted no sheet at all and rides on the entry's (7.4, 8).
      let urls: readonly string[];
      if (own.url) {
        urls = [own.url, ...own.css];
      } else if (own.css.length > 0) {
        urls = own.css;
      } else {
        urls = manifest.entryCss;
      }
      for (const url of urls) {
        add(file, url, isCritical ? manifest.text(url) : null, isCritical);
      }
    }
    return out;
  };
  // Nothing here is waited for: a build has every sheet's text in the manifest already. The collector's
  // contract is still the awaited one of dev, so the answer is handed over as a resolved promise rather than
  // an `async` that never suspends.
  const collect = (sheets: readonly StyleInput[]): Promise<string> => Promise.resolve(renderStyleTags(tags(sheets)));
  return Object.assign(collect, { tags: (sheets: readonly StyleInput[]) => Promise.resolve(tags(sheets)) });
}

/**
 * The client bundle copied beside the documents, so one folder is deployable (8).
 *
 * The manifest is left out: it names a build's internals to a server that is not shipping, and a host that
 * serves a folder it did not mean to serve is how `/.vite` ends up public.
 */
function copyAssets(clientDir: string, dir: string, ssg: SsgOptions): void {
  if (ssg.assets === false) {
    return;
  }
  if (path.resolve(clientDir) === path.resolve(dir)) {
    return;
  }
  if (!existsSync(clientDir)) {
    return;
  }
  cpSync(clientDir, dir, {
    filter: (src) => path.relative(clientDir, src).split(/[\\/]/)[0] !== '.vite',
    recursive: true,
  });
}

function decodeSafe(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/**
 * A manifest key, without the marks a build puts on an import (8).
 *
 * `?v=…` and `?used` are Vite's own query strings, and a css module arrives as `index.css` from one table and
 * `index.css?used` from another; the file the author wrote is the name the route table knows. A leading slash
 * is how the generated table spells its imports, and the manifest spells the same file without one.
 */
function demangle(key: string): string {
  const bare = key.split('?')[0] ?? key;
  return bare.replace(/^\.\//, '').replace(/^\/+/, '');
}

function escapeAttr(value: string): string {
  return value.replaceAll(/[&<>"]/g, (ch) => ESCAPED.get(ch) ?? ch);
}

function escapeText(value: string): string {
  return value.replaceAll(/[&<>]/g, (ch) => ESCAPED.get(ch) ?? ch);
}

/**
 * The manifest a client pass left behind, `null` when there is none (8).
 *
 * Two spellings, because Vite writes `.vite/manifest.json` unless the project moved it — and a server that was
 * handed the folder is not going to be told which of the two a config asked for.
 */
function findManifestFile(dir: string): null | string {
  for (const name of [path.join('.vite', 'manifest.json'), 'manifest.json']) {
    const at = path.join(dir, name);
    if (existsSync(at)) {
      return at;
    }
  }
  return null;
}

/** Whether one path sits under another, on either spelling of a separator (8). */
function isInside(parent: string, child: string): boolean {
  const relative = path.relative(parent, child);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

/** A url prefix with exactly one trailing slash, which is how Vite spells `base` in an emitted path (8). */
function normalizeBase(base: string): string {
  const trimmed = base.replace(/\/+$/, '');
  return trimmed === '' ? '/' : `${trimmed}/`;
}

/**
 * The export folder, emptied before it is written (8).
 *
 * Only inside the build's own output, which is the one folder the framework owns: an author who pointed `dir`
 * at `src` gets their files back, because a build is allowed to overwrite `dist` and nothing else.
 */
function prepareOut(out: string, dir: string, clientDir: string): void {
  // A folder that is one of the bundles is not an export to rebuild; it is the build itself (8).
  if (path.resolve(dir) === path.resolve(clientDir)) {
    return;
  }
  if (isInside(out, dir)) {
    rmSync(dir, { force: true, recursive: true });
  }
}

/**
 * The site written out as files (8).
 *
 * Rendered through the same `createHandler` a server runs, so a page's middleware, its loader and its `<head>`
 * are the ones the deployment answers with; the difference is only where the assets come from — the manifest of
 * the pass that already ran — and that an answer becomes a file rather than a response.
 *
 * The table is read from source through Vite's ssr loader rather than from `dist/server`, because a project's
 * server entry is its own program: it may bind a port, and nothing promises it exports the routes. The render
 * server is opened with `mode: 'production'` for the same reason the output is a production one — a loader that
 * branches on the mode has to see the mode its markup ships in (8).
 */
export async function prerenderApp(options: BuildOptions = {}): Promise<SsgResult> {
  const vite = await loadVite();
  const root = resolveAppRoot(options);
  const ssg = resolveSsg(options) ?? {};
  const passes = buildConfigs(options);
  const dir = ssgDir(options, ssg, buildOut(options, root));
  const manifest = readManifest(passes.clientDir, { base: options.base ?? '/', entry: resolveEntryUrl(options) });
  // The reader forgives an empty manifest, the writer cannot: without one a document names neither a script nor a
  // sheet, and shipping a path into `src` would publish a site that loads nothing (8).
  if (findManifestFile(passes.clientDir) === null) {
    throw new MoteError('E_MANIFEST_MISSING', {
      detail: 'the static export names built assets, so the client pass has to run first and keep its manifest',
      path: toPosixPath(path.relative(root, path.join(passes.clientDir, '.vite', 'manifest.json'))),
    });
  }
  const runtime = await import('../server/index.js');
  const server = await vite.createServer(renderConfig(passes, ssg));
  const origin = ssg.origin ?? DEFAULT_ORIGIN;

  try {
    const mod = (await server.ssrLoadModule('mote:routes/server')) as { routes: readonly RouteRecord[] };
    const table = compileRoutes(mod.routes);
    const plan = await runtime.prerenderUrls({
      missing: ssg.missing,
      routes: mod.routes,
      table,
      urls: ssg.urls,
    });
    if (plan.skipped.length > 0) {
      server.config.logger.warn(
        `mote: prerender left ${plan.skipped.length} route(s) to a server: ${plan.skipped.join(', ')}`,
      );
    }
    const handle: RequestHandler = runtime.createHandler({
      bodyBefore: ssg.bodyBefore,
      comments: ssg.comments === true,
      entry: manifest.entry ?? undefined,
      head: ssg.head,
      hydrate: ssg.hydrate,
      lang: ssg.lang,
      middleware: ssg.middleware,
      notFound: ssg.notFound,
      onError: ssg.onError,
      routes: mod.routes,
      styles: ssg.styles === false ? undefined : buildStyles(manifest),
      table,
    });

    prepareOut(buildOut(options, root), dir, passes.clientDir);
    copyAssets(passes.clientDir, dir, ssg);
    const written = new Map<string, string>();
    for (const url of plan.urls) {
      const file = urlToFile(dir, url);
      const earlier = written.get(file);
      if (earlier !== undefined && earlier !== url) {
        throw new MoteError('E_PRERENDER_COLLISION', {
          detail: `${earlier} is written to the same file (${toPosixPath(path.relative(root, file))})`,
          path: url,
        });
      }
      written.set(file, url);
      const response = await handle(new Request(new URL(url, origin).toString()));
      const body = await readAnswer(response, url, ssg.lang);
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, body, 'utf8');
    }
    return { dir, skipped: plan.skipped, urls: plan.urls };
  } finally {
    await server.close();
  }
}

/**
 * The text a response is worth writing (8).
 *
 * A file has no status line, so an answer that was not markup is a mistake in a page rather than a different
 * kind of page: `404` means the url is not in the table, `500` means a loader threw, and a `200` of JSON means a
 * route was written for an api. A redirect is the one non-document that can be exported — a host cannot be told
 * about it, so the page says it instead.
 */
async function readAnswer(response: Response, url: string, lang?: string): Promise<string> {
  const { status } = response;
  if (status >= 300 && status < 400) {
    const to = response.headers.get('location');
    if (to === null) {
      throw new MoteError('E_PRERENDER_STATUS', { detail: `it answered ${status} with no location`, path: url });
    }
    return redirectPage(to, lang);
  }
  if (status >= 400) {
    throw new MoteError('E_PRERENDER_STATUS', { detail: `it answered ${status}`, path: url });
  }
  const type = response.headers.get('content-type') ?? '';
  if (type !== '' && !type.includes('text/html')) {
    throw new MoteError('E_PRERENDER_STATUS', { detail: `it answered ${type}, which is not a document`, path: url });
  }
  return await response.text();
}

/**
 * The manifest of a finished client build (8).
 *
 * Missing file is an empty manifest rather than a throw: a project whose build ran with `manifest: false` still
 * has a bundle, and a server that links `/src/index.ts` is a clearer failure than a reader that could not say
 * what it found.
 */
export function readManifest(dir: string, options: ReadManifestOptions = {}): AppManifest {
  const base = normalizeBase(options.base ?? '/');
  const raw = readRaw(dir);
  const byKey = new Map<string, RawChunk>();
  for (const [key, chunk] of Object.entries(raw)) {
    byKey.set(demangle(key), chunk);
  }
  const toUrl = (file: string | undefined): null | string => (file ? `${base}${toPosixPath(file)}` : null);
  const toUrls = (files: readonly string[] | undefined): string[] => [
    ...new Set((files ?? []).map((file) => toUrl(file)).filter((url): url is string => url !== null)),
  ];

  const wanted = options.entry ? demangle(options.entry) : null;
  const entryKey =
    wanted !== null && byKey.has(wanted) ? wanted : ([...byKey.keys()].find((key) => byKey.get(key)?.isEntry) ?? null);
  const entryChunk = entryKey === null ? null : (byKey.get(entryKey) ?? null);
  // What the entry imports statically has to be fetched before the app boots, so it belongs with the entry (8).
  const entryJs = entryChunk
    ? [
        ...new Set(
          [
            toUrl(entryChunk.file),
            ...(entryChunk.imports ?? []).map((key) => toUrl(byKey.get(demangle(key))?.file)),
          ].filter((url): url is string => url !== null),
        ),
      ]
    : [];
  const entryCss = toUrls(entryChunk?.css);

  const NONE: ManifestChunk = { css: [], js: [], url: null };
  const chunk = (file: string): ManifestChunk => {
    const own = byKey.get(demangle(file));
    if (!own?.file) {
      return NONE;
    }
    const emitted = toUrl(own.file);
    const css = toUrls(own.css);
    // A stylesheet module is its own emitted file, which is how a dynamic css import reaches the document (8).
    if (CSS_FILE.test(own.file)) {
      return { css, js: [], url: emitted };
    }
    // Anything else that is not a script — an image, a font — is neither, and a server has no tag to write (8).
    return { css, js: emitted !== null && JS_FILE.test(own.file) ? [emitted] : [], url: null };
  };

  const manifest: AppManifest = {
    base,
    chunk,
    dir,
    entry: entryChunk ? toUrl(entryChunk.file) : null,
    entryCss,
    text(url: string): null | string {
      const bare = url.startsWith(base) ? url.slice(base.length) : url.replace(/^\/+/, '');
      try {
        return readFileSync(path.join(dir, bare), 'utf8');
      } catch {
        return null;
      }
    },
    urls(files: readonly string[]): { css: string[]; js: string[] } {
      const js = [...entryJs];
      const css = [...entryCss];
      for (const file of files) {
        const one = chunk(file);
        // A module with no chunk of its own was folded into the entry, and its sheet is already listed (8).
        if (one.url) {
          css.push(one.url);
        }
        for (const url of one.css) {
          css.push(url);
        }
        for (const url of one.js) {
          js.push(url);
        }
      }
      return { css: [...new Set(css)], js: [...new Set(js)] };
    },
  };
  return manifest;
}

function readRaw(dir: string): Record<string, RawChunk> {
  const at = findManifestFile(dir);
  if (at === null) {
    return {};
  }
  try {
    const parsed: unknown = JSON.parse(readFileSync(at, 'utf8'));
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, RawChunk>) : {};
  } catch {
    return {};
  }
}

/** The page a host with no redirect table still follows: a meta refresh and a link for a crawler (8). */
function redirectPage(location: string, lang?: string): string {
  const href = escapeAttr(location);
  return [
    '<!doctype html>',
    `<html lang="${escapeAttr(lang ?? 'en')}">`,
    '<head>',
    '<meta charset="utf-8">',
    `<meta http-equiv="refresh" content="0; url=${href}">`,
    `<link rel="canonical" href="${href}">`,
    '<title>Moved</title>',
    '</head>',
    '<body>',
    `<p>This page moved to <a href="${href}">${escapeText(location)}</a>.</p>`,
    '</body>',
    '</html>',
    '',
  ].join('\n');
}

/**
 * The Vite server the export renders through: the pass that reads server code, without its build (8).
 *
 * `middlewareMode` because nothing is listened on — the urls are asked for as `Request` objects — and `hmr: false`
 * because a watcher pointed at a folder a build is writing to would rebuild the project out of its own output.
 */
function renderConfig(passes: BuildPasses, ssg: SsgOptions): InlineConfig {
  const { build: _build, ...rest } = passes.server ?? passes.client;
  const merged = mergeConfig(rest, ssg.config ?? {});
  return {
    ...merged,
    mode: 'production',
    server: { ...merged.server, hmr: false, middlewareMode: true },
  };
}

/** The folder one pass writes to, which is the project's `build.outDir` when it named one (8). */
function resolveOutDir(config: InlineConfig, root: string, fallback: string): string {
  const out = config.build?.outDir;
  return typeof out === 'string' ? path.resolve(root, out) : fallback;
}

/** The file the server pass is entered through, `null` when the project asked for no server bundle (8). */
function resolveServerEntry(options: BuildOptions, root: string): null | string {
  if (options.serverEntry === false) {
    return null;
  }
  const file = options.serverEntry ?? DEFAULT_SERVER_ENTRY;
  const at = path.join(root, file.replace(/^\/+/, '').replaceAll('\\', '/'));
  if (!existsSync(at)) {
    throw new MoteError('E_SERVER_ENTRY_MISSING', { path: toPosixPath(path.relative(root, at)) });
  }
  return at;
}

// --- the static export ----------------------------------------------------------------------------

/** The export's options, `null` when the build was not asked to write files (8). */
function resolveSsg(options: BuildOptions): null | SsgOptions {
  const { ssg } = options;
  if (ssg === undefined || ssg === false) {
    return null;
  }
  return ssg === true ? {} : ssg;
}

/** The folder the export lands in: beside the two bundles, unless the author named one (8). */
function ssgDir(options: BuildOptions, ssg: SsgOptions, out: string): string {
  return ssg.dir ? path.resolve(resolveAppRoot(options), ssg.dir.replace(/[\\/]+$/, '')) : path.join(out, 'public');
}

/**
 * The file one url becomes (8).
 *
 * `/blog/a` is written as `blog/a/index.html`, which is how a static host serves the url without a redirect and
 * what makes a trailing slash the same page rather than a second one. A url ending in a file name keeps it —
 * `about.html` in a hand-written list is the author saying where it goes — and text that cannot be a segment is
 * refused rather than resolved, because an export that walked out of its folder would overwrite the project.
 */
function urlToFile(dir: string, url: string): string {
  const { pathname } = splitUrl(url);
  const clean = decodeSafe(pathname).replace(/^\/+/, '').replace(/\/+$/, '');
  const pieces = clean === '' ? [] : clean.split('/');
  if (pieces.some((piece) => piece === '' || piece === '.' || piece === '..')) {
    throw new MoteError('E_PRERENDER_URL', { detail: 'it is not a path a file can hold', path: url });
  }
  if (HTML_FILE.test(pieces[pieces.length - 1] ?? '')) {
    return path.join(dir, ...pieces);
  }
  return pieces.length === 0 ? path.join(dir, 'index.html') : path.join(dir, ...pieces, 'index.html');
}

export { DEFAULT_OUT_DIR, DEFAULT_SERVER_ENTRY };
