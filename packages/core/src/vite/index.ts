/**
 * The Vite plugin: templates in, diagnostics out.
 *
 * Three things come out of it (4, 5):
 *
 * - a `.html` file imported from code goes through `transform` and becomes a descriptor module — the parsed
 *   markup plus its file, which is what `routeComponent` turns into a component;
 * - a `.html` file served as a page entry goes through `transformIndexHtml`, which applies the comment rule of
 *   2.12 and hands the document over byte for byte otherwise;
 * - the virtual `mote:routes` module is the route table read from the folder layout, every entry behind a
 *   dynamic import so a route the visitor never reaches never enters the initial chunk (4). The
 *   `mote:routes/server` variant is the same table with the folder's `index.server.ts` named, which is the only
 *   form a server may load (6); the virtual `mote:styles` module is the collector that says which of a route's
 *   sheets are inlined into `<head>` and which the browser is pointed at (7.4);
 *
 * Markup carries no logic: a module's scripts live in `index.client.ts` and its styles in `index.css`
 * (1.1), so the plugin reads a template and never a `<script>` block inside one — and reads each of those
 * files as the module part it is: a template gets its scope marker written into it, a stylesheet gets the
 * same marker on every selector (7.1).
 *
 * Both template paths run the same compile: parse, then type-check the expressions. Diagnostics come back as
 * one error at the first offending position, so an editor and a build log point at the line the author
 * wrote. Branch on `err.code` (`isMoteError`), not on the text.
 *
 * Exported as `@mote-js/core/vite`.
 */

import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';

import { MoteError } from '../err-code/index.js';
import { collectRouteFiles, DEFAULT_LAYOUT_FILE, generateRoutesModule } from '../router/routes.js';
import { parseTemplate } from '../template/parse.js';
import { generateComponentsModule, scanComponents } from './components.js';
import {
  createScopeIndex,
  isGlobalCss,
  markOffset,
  markTemplate,
  scopeAttribute,
  scopeCss,
  scopeMarker,
} from './styles.js';
import { disposeTypecheck, invalidateTypecheck, typecheckTemplate } from './typecheck.js';

import type { EnvironmentModuleGraph, Plugin, ViteDevServer } from 'vite';
import type { RouteFileEntry } from '../router/routes.js';
import type { ParsedTemplate, TemplateDiagnostic, TemplateNode } from '../template/parse.js';
import type { ComponentFolder } from './components.js';
import type { ScopeIndex } from './styles.js';
import type { TypecheckResult } from './typecheck.js';

type CacheEntry = {
  info: TemplateInfo;
  source: string;
};

/** What the template parser and the prop checker are told about components: the option wins over the scan (1.8). */
type ComponentIndex = {
  /** The folders the components folder describes, which is what `mote:components` registers (1.8). */
  folders: null | readonly ComponentFolder[];
  /** Tag to the module whose default export declares its props; absent, nothing checks attribute names. */
  modules: Readonly<Record<string, string>> | undefined;
};

export type MotePluginOptions = {
  /**
   * Components usable in templates (1.8): a list of registered tags, or a tag to module map that also enables
   * checking attribute names against props.
   *
   * Omitted is the usual case, and the usual case reads the folder layout: every `src/components/<tag>` is a
   * component, and a tag its folder does not define is a custom element the browser draws (1.8). Naming the
   * option here replaces the scan — a library that ships its components from a package registers them itself.
   */
  components?: Readonly<Record<string, string>> | readonly string[];
  /** Keep HTML comments (2.12). Defaults to `true` in dev, `false` in a production build. */
  keepComments?: boolean;
  /**
   * The folder the route table is read from, posix and relative to the root (4). Default `src/pages`; a
   * project that keeps its pages elsewhere names it here rather than fighting the convention.
   */
  pages?: string;
  /** Project root; taken from the resolved Vite config when omitted. */
  root?: string;
  /** Serve `mote:routes` (5). Default on; false for a project that writes its own table (4). */
  routes?: boolean;
  /**
   * The site shell, posix and relative to the root (4). Default `src/layout.html` — the same `layout.html`
   * name one folder above the pages folder; `false` for a project that wraps its documents once.
   *
   * The file is not a route: it is the level every chain starts with, above whatever the pages root's own
   * `layout.html` does. Its markup, logic, server module and stylesheet are read by the same names.
   */
  shell?: false | string;
  /**
   * The folders whose module styles are scoped, posix and relative to the root (7.1, 7.2).
   *
   * Default the source folder (`src`), which is where 1.1 puts both pages and components: a sheet is scoped
   * when a template of the same name sits beside it, so the list decides where the convention looks rather
   * than which files are the project's. Globality has its own marker — a sheet named `global.css` or
   * `*.global.css` is global wherever it sits (7.2).
   */
  styleDirs?: readonly string[];
  /**
   * Scope a module's `index.css` and write the marker into its markup (7). Default on; off leaves every
   * stylesheet global, which is what a project with a utility framework under it would ask for.
   */
  styles?: boolean;
  /** Type-check `{}` expressions through the TypeScript Language Service. Default `true`. */
  typecheck?: boolean;
};

/** What a compiled template consists of, before the renderer turns it into code. */
export type TemplateInfo = {
  checked: null | TypecheckResult;
  diagnostics: TemplateDiagnostic[];
  file: string;
  parsed: ParsedTemplate;
};

/** The registry the components folder is, imported by both halves of the generated table (1.8). */
const COMPONENTS_ID = 'mote:components';

const COMPONENTS_MODULE = `\0${COMPONENTS_ID}`;

/** The name that says a sheet is inlined into every document, whatever the route asked for (7.4). */
const CRITICAL_CSS = /\.critical\.css$/i;

/**
 * The specifiers an app imports the generated table with, and the ids they resolve to (5, 6).
 *
 * Two modules rather than one table that knows which environment it is in: the client must not even name a
 * server module, and a build is only that sure of it if the two are two files.
 */
const ROUTES_ID = 'mote:routes';

const ROUTES_MODULE = `\0${ROUTES_ID}`;

const SERVER_ROUTES_ID = 'mote:routes/server';

const SERVER_ROUTES_MODULE = `\0${SERVER_ROUTES_ID}`;

/** The collector a server imports instead of rebuilding the project's style rules (7.4). */
const STYLES_ID = 'mote:styles';

const STYLES_MODULE = `\0${STYLES_ID}`;

/**
 * Id of a `.css` module request, `null` for anything else (7.1).
 *
 * A stylesheet imported from a template's inline block is Vite's own `html-proxy` module and is not a
 * module's file, so it keeps no scope of its own; a `.css` with a query (`?used`, `?direct`) is the same
 * file asked for in another form and is scoped the same way.
 */
function cssRequest(id: string): null | string {
  const bare = id.split('?')[0] ?? id;
  if (id.includes('html-proxy') || !bare.endsWith('.css')) {
    return null;
  }
  return path.resolve(bare);
}

// --- ids ------------------------------------------------------------------------------------------

/**
 * The file a percent-encoded url names, as an id, `null` for anything else (8).
 *
 * A dynamic folder is spelled `[slug]` on disk, and `encodeURI` — which a bundler runs over a specifier before
 * anyone is asked about it — escapes the brackets and leaves the rest of the path alone. The encoded url is
 * then looked for as a file name, and there is no such file: the two spellings are joined back here, at the
 * one hook a dev server, a build and a render all pass through. The answer is a filesystem path, because an
 * id is what every other resolver hands back, and a url kept in that place reads as a file nobody has.
 * Only a name that decodes to a file which exists is an answer, so a project that typed a literal `%` in a
 * folder is left to its own resolver.
 */
function decodedRequest(id: string, root: string): null | string {
  const at = id.indexOf('?');
  const bare = at === -1 ? id : id.slice(0, at);
  if (!bare.includes('%')) {
    return null;
  }
  let text: string;
  try {
    text = decodeURIComponent(bare);
  } catch {
    return null;
  }
  if (text === bare) {
    return null;
  }
  const file = path.resolve(text.startsWith('/@fs/') ? text.slice(5) : path.join(root, text));
  if (!existsSync(file)) {
    return null;
  }
  const posix = file.replaceAll('\\', '/');
  return at === -1 ? posix : `${posix}${id.slice(at)}`;
}

/**
 * A `.html` import becomes a descriptor of the template.
 *
 * Nothing of the module's logic travels in it: scripts are `index.client.ts` and styles are `index.css`
 * (1.1), read by their own loaders. The markup itself does travel, because that is what `routeComponent`
 * hands the renderer, and the parse of it happens once per component rather than once per render (3).
 *
 * `scope` is the module's own marker, written into every element the template creates (7.1). It is added here
 * rather than before the parse: a diagnostic must point at the line the author wrote, not at the same line
 * with an attribute the author never typed spliced into it.
 */
function describe(info: TemplateInfo, scope: null | string): string {
  const source = scope === null ? info.parsed.source : markTemplate(info.parsed.source, info.parsed.nodes, scope);
  const payload = { file: info.parsed.file, source };
  return [
    '// Generated from a .html template by @mote-js/core/vite.',
    '// The renderer parses this markup on first use and caches the plan it reads.',
    `export const template = ${JSON.stringify(payload)};`,
    'export default template;',
    '',
  ].join('\n');
}

/** The offending line with a caret under the reported range, Vite-style. */
function frame(source: string, diagnostic: TemplateDiagnostic): string {
  const lineStart = source.lastIndexOf('\n', diagnostic.start - 1) + 1;
  const lineEnd = source.indexOf('\n', lineStart);
  const line = source.slice(lineStart, lineEnd < 0 ? source.length : lineEnd);
  const caretStart = Math.max(0, diagnostic.start - lineStart);
  const caretWidth = Math.max(1, Math.min(diagnostic.end - diagnostic.start, Math.max(1, line.length - caretStart)));
  return `${line}\n${' '.repeat(caretStart)}${'^'.repeat(caretWidth)} ${diagnostic.detail}`;
}

/** Id of a plain `.html` module request, `null` for anything else. */
function htmlRequest(id: string): null | string {
  const bare = id.split('?')[0] ?? id;
  if (id.includes('html-proxy') || !bare.endsWith('.html')) {
    return null;
  }
  return path.resolve(bare);
}

/**
 * Whether this import is being resolved for the browser (6).
 *
 * Two generations of Vite answer the question differently — `this.environment` from 6 on, the hook's `ssr`
 * flag before that — and a plugin that cannot tell assumes nothing: refusing a build that never asked to be
 * refused is worse than letting one server file through.
 */
function isClientRequest(that: unknown, hook: unknown): boolean {
  const name = (that as { environment?: { name?: unknown } }).environment?.name;
  if (typeof name === 'string') {
    return name === 'client';
  }
  return (hook as undefined | { ssr?: unknown })?.ssr === false;
}

/** A file the convention compiles rather than passes through: markup, a page's logic, a sheet (1.1). */
function isModuleFile(file: string): boolean {
  return /(?:\.html|\.css|\.(?:client|server)\.tsx?)$/.test(file);
}

/** A page's server module, by the name the convention gives it (6). */
function isServerModule(id: string): boolean {
  return /\.server\.tsx?$/.test(id.split('?')[0] ?? id);
}

/**
 * Whether this module is being loaded for the server (7.4, 8).
 *
 * The same guard `isClientRequest` reads, answering the other way round and failing open: an environment the
 * plugin cannot name is treated as the browser's, because a sheet missing from a bundle leaves a page drawn
 * without styles, and a sheet in a server bundle costs nothing but bytes.
 */
function isSsrRequest(that: unknown): boolean {
  return (that as { environment?: { name?: unknown } }).environment?.name === 'ssr';
}

/** Whether a file sits under the pages folder, where a change means a different table (5). */
function isUnderPages(file: string, dir: string): boolean {
  const relative = path.relative(dir, file);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

function lineColumn(source: string, offset: number): { column: number; line: number } {
  let line = 1;
  let lineStart = 0;
  const upto = Math.min(Math.max(0, offset), source.length);
  for (let i = 0; i < upto; i += 1) {
    if (source[i] === '\n') {
      line += 1;
      lineStart = i + 1;
    }
  }
  return { column: upto - lineStart + 1, line };
}

export function motePlugin(options: MotePluginOptions = {}): Plugin {
  const cache = new Map<string, CacheEntry>();
  let root = options.root ?? process.cwd();
  let isProduction = false;
  let dev: null | ViteDevServer = null;
  // Resolved lazily: `configResolved` is what moves the root, and the pages folder is read after that.
  const pagesDir = (): string => (options.pages ?? 'src/pages').replace(/\/+$/, '');
  const pagesRoot = (): string => path.join(root, pagesDir());
  /** The folder the project's own modules live in: the pages folder's parent, or the conventional `src` (1.1). */
  const srcDir = (): string => {
    const pages = pagesDir();
    return pages.includes('/') ? pages.slice(0, pages.lastIndexOf('/')) : 'src';
  };
  /**
   * The site shell's name, `false` when the project wants one wrapper only (4).
   *
   * Beside the pages folder rather than inside it, which is what makes it the site rather than a route: the
   * scan of the pages folder returns documents, and this file is the level they are all put into.
   */
  const shellFile = (): false | string => {
    const named = options.shell;
    if (named === false) {
      return false;
    }
    const clean = (named ?? `${srcDir()}/${DEFAULT_LAYOUT_FILE}`).replace(/\/+$/, '');
    return clean.endsWith('.html') ? clean : `${clean}.html`;
  };
  /** The shell's five files as root-relative paths; only the markup has to be there for the level to exist (4, 6, 7). */
  const shellFiles = (): string[] => {
    const named = shellFile();
    if (named === false) {
      return [];
    }
    const base = named.slice(0, -'.html'.length);
    return [named, `${base}.client.ts`, `${base}.server.ts`, `${base}.css`, `${base}.critical.css`].filter((file) =>
      existsSync(path.join(root, file)),
    );
  };
  // The scope index is built once per process and never dropped: a marker that changed between two renders of
  // the same file would leave a page styled by nothing (7.1), and the lookup is per file anyway.
  let scopes: null | ScopeIndex = null;
  const hasStyles = (): boolean => options.styles !== false;
  const scopeIndex = (): ScopeIndex => {
    scopes ??= createScopeIndex({ dirs: styleDirs(), root });
    return scopes;
  };

  /**
   * The folders whose modules are scoped (7.1, 7.2).
   *
   * The source folder, which holds both the pages and the components of 1.1's layout. What a sheet outside it
   * — `assets/reset.css`, a theme a project keeps beside `dist` — has to know is only that nothing scopes it:
   * globality is decided by the name (`isGlobalCss`) and by the absence of a template of the same name, not by
   * a folder being missing from this list.
   */
  const styleDirs = (): string[] =>
    options.styleDirs ? options.styleDirs.map((dir) => dir.replace(/\/+$/, '')) : [srcDir()];

  /**
   * The sheets every document inlines: each `*.critical.css` under the source folder (7.2, 7.4).
   *
   * A name rather than an option, because the list belongs to the project's files and not to its build: the
   * author decides whether the first paint comes from a global sheet or from a component's own, and a sheet
   * they delete stops being inlined without a config line going stale beside it.
   */
  const criticalCss = (): string[] =>
    sheetsUnder(path.join(root, srcDir()), srcDir(), (name) => CRITICAL_CSS.test(name));

  /** The sheets the author named global rather than module-owned: `global.css`, `theme.global.css` (7.2). */
  const globalCss = (): string[] => sheetsUnder(path.join(root, srcDir()), srcDir(), isGlobalCss);

  /**
   * Every sheet a document carries whatever the route asked for (7.2, 7.4).
   *
   * Three sources, one sorted list: the sheets named global, the sheets named critical, and a component's own
   * sheet — which is eager because the registry is (1.8). The dev collector inlines the list, and the client
   * table imports it so that a build folds the same text into the entry chunk: one rule, both paths.
   */
  const attachedCss = (): string[] =>
    [...new Set([...globalCss(), ...criticalCss(), ...(hasStyles() ? componentCss() : [])])].sort();

  /**
   * The components folder the scan reads (1.1, 1.8).
   *
   * Beside the pages folder, which is the whole of 1.1's layout — a project that moves its pages moves its
   * components with them rather than naming the same folder twice.
   */
  const componentsDir = (): string => `${srcDir()}/components`;
  // The scan is read per question and dropped when a file under it moves: a folder appearing is a tag a
  // template can use the moment it is saved, and a table built at startup would keep saying it is unknown (1.8).
  let componentCache: ComponentIndex | null = null;
  const componentIndex = (): ComponentIndex => {
    if (componentCache) {
      return componentCache;
    }
    const given = options.components;
    // A list of tags says nothing about props, so only a map turns the attribute check on (2.2). The scan is
    // off because the author registered the tags themselves — `mote:components` would only duplicate it.
    if (given) {
      componentCache = {
        folders: null,
        modules: Array.isArray(given) ? undefined : (given as Readonly<Record<string, string>>),
      };
      return componentCache;
    }
    const folders = scanComponents(pageFiles(path.join(root, componentsDir()), componentsDir()), {
      dir: componentsDir(),
    });
    // The checker reads props out of the logic module through the language service, which asks for a file name
    // it can open rather than a specifier it would have to resolve (2.2, 1.8).
    const modules: Record<string, string> = {};
    for (const folder of folders) {
      if (folder.logic) {
        modules[folder.tag] = path.resolve(root, folder.logic);
      }
    }
    componentCache = { folders, modules: Object.keys(modules).length > 0 ? modules : undefined };
    return componentCache;
  };

  const compile = (file: string, code: string, shouldKeepComments: boolean): TemplateInfo => {
    const hit = cache.get(file);
    if (hit && hit.source === code) {
      return hit.info;
    }

    const parsed = parseTemplate(code, {
      file: toDisplayPath(file, root),
      keepComments: shouldKeepComments,
    });
    const checked =
      options.typecheck === false ? null : typecheckTemplate(parsed, { components: componentIndex().modules, file });
    const diagnostics = [...parsed.diagnostics, ...(checked?.diagnostics ?? [])];

    const info: TemplateInfo = { checked, diagnostics, file, parsed };
    cache.set(file, { info, source: code });
    return info;
  };

  /** The table the folder layout describes, read now rather than cached: a page can appear at any moment (4). */
  const routeEntries = (): RouteFileEntry[] =>
    // The shell sits outside the folder the scan walks, so its own files are added by name (4).
    collectRouteFiles([...pageFiles(pagesRoot(), pagesDir()), ...shellFiles()], {
      pagesDir: pagesDir(),
      shellFile: shellFile(),
    });

  /** The folders the scan found, empty when the project named its own components (1.8). */
  const componentFolders = (): readonly ComponentFolder[] => componentIndex().folders ?? [];

  /** The sheet each component folder owns, which is eager for the same reason its tag is (1.8, 7). */
  const componentCss = (): string[] => componentFolders().flatMap((folder) => (folder.style ? [folder.style] : []));

  /**
   * The source of `mote:components` (1.8).
   *
   * Empty when the project named its own components: a plugin that generated a registry then would either
   * duplicate what the author registered or fight it, and the option is the way to say "the folders are not the
   * answer here" — a component library shipping from a package has no `src/components` to scan.
   *
   * A block's stylesheet travels with its registration, which is why the import is asked for only where a
   * document is drawn: an ssr bundle has no use for CSS text, and emitting the import there would only put a
   * second copy of the sheet in a build that never links it (7.4, 8).
   */
  const componentsSource = (hasSheets = true): string =>
    generateComponentsModule(componentFolders(), { resolve: (file) => `/${file}`, sheets: hasSheets });

  /** What the generated table imports before it is read: the registry, when this project has one (1.8). */
  const tableSetup = (): string[] => (componentFolders().length > 0 ? [COMPONENTS_ID] : []);

  /**
   * The source of one route module (5, 6).
   *
   * Specifiers are rooted at the project (`/src/pages/blog/index.html`), which is the one form a dev server,
   * a build and a preview all resolve the same way — an absolute path with a drive letter would do none of them.
   * Only the server variant names the folders' `*.server.ts`, so a client chunk cannot pull a loader in by
   * accident (5).
   */
  const routesSource = (variant: 'client' | 'server' = 'client'): string =>
    // The server table names the sheets but never imports them: a stylesheet is compiled for a browser, and
    // the render's own graph has nothing to do with one (7.4, 8).
    generateRoutesModule(routeEntries(), {
      // Only the module a browser runs has a page to put back, and only a watcher has an update to answer (8).
      hot: variant === 'client' && !isProduction,
      loaders: variant === 'server',
      resolve: (file) => `/${file}`,
      // A server renders component markup exactly as a browser does, so both tables come with the registry (1.8).
      setup: tableSetup(),
      // Only the browser's table pulls the sheets every document wears into its own graph; a build folds them
      // into the entry chunk, which is what lets the export inline them without reading the source again (7.4, 8).
      sheets: variant === 'server' ? [] : attachedCss(),
      styles: variant !== 'server',
    });

  /**
   * The source of `mote:styles` (7.4).
   *
   * The root and the folder list are the plugin's, and a project's server has no way to know them — which is
   * why this is a generated module and not a call the author writes. The reader goes to disk per request, so a
   * stylesheet edit shows up on the next render without an invalidation (7.4).
   */
  const stylesSource = (): string => {
    const at = JSON.stringify(root.replaceAll('\\', '/'));
    return [
      '// Generated by @mote-js/core/vite: what this project inlines and what it links (7.4).',
      '// Editing this file changes nothing: the sheets are the folder layout and the plugin options.',
      "import { createScopeIndex, createStyleCollector, createStyleReader } from '@mote-js/core/vite';",
      '',
      `const scopes = createScopeIndex({ root: ${at}, dirs: ${JSON.stringify(styleDirs())} });`,
      `export const read = createStyleReader({ root: ${at}, scopes });`,
      `export const styles = createStyleCollector({ read: ${hasStyles() ? 'read' : 'undefined'}, critical: ${JSON.stringify(attachedCss())} });`,
      '',
      'export default styles;',
      '',
    ].join('\n');
  };

  /** Whether an absolute id is one of the shell's files, named rather than scanned (4). */
  const isShellFile = (file: string): boolean => {
    const named = shellFile();
    if (named === false) {
      return false;
    }
    const base = path.resolve(root, named).replaceAll('\\', '/').slice(0, -'.html'.length);
    const at = file.replaceAll('\\', '/');
    return [`${base}.client.ts`, `${base}.critical.css`, `${base}.css`, `${base}.html`, `${base}.server.ts`].includes(
      at,
    );
  };

  /**
   * The folders whose modules a page is built from (4, 7).
   *
   * The same list 7.1 scopes styles by, for the same reason: everything under it can change what the mounted
   * page is, which is what decides whether the table and the render have to be asked again (5, 8).
   */
  const isOwnedFile = (file: string): boolean =>
    styleDirs().some((dir) => isUnderPages(file, path.join(root, dir))) ||
    // The shell belongs to no folder the scan walks, and every document is built inside it (4).
    isShellFile(file) ||
    // A sheet appearing or disappearing changes what every document inlines (7.2, 7.4).
    isAttachedFile(file);

  /**
   * A sheet the conventions attach to every document: named global, named critical, a component's own
   * (7.2, 7.4). The list is baked into `mote:styles` and into the client table, so its files are the ones a
   * change has to report.
   */
  const isAttachedFile = (file: string): boolean =>
    /\.css$/i.test(file) &&
    (isGlobalCss(file) || CRITICAL_CSS.test(file) || isUnderPages(file, path.join(root, componentsDir())));

  /**
   * The server's own modules, dropped for a file a render reads (6, 8).
   *
   * `dev.moduleGraph` is the graph a browser's url talks to; the handler was built from a table that is a node
   * of the ssr environment, and Vite gets to that environment a turn later than this hook. A document
   * re-requested inside the turn is drawn by the loader the author just replaced, or — when the table was
   * re-imported while its own module was still cached half-written — by no loader at all. Both are named here,
   * so the reload a page is asked to do meets a graph that has already forgotten them.
   */
  const dropSsrGraph = (file: string): void => {
    // Vite's declaration promises an `environments` map that always carries an `ssr` entry. Neither half holds
    // on the hosts this plugin runs: Vite 5 had no environments map at all, and an environment is named `ssr`
    // only by convention. The annotation is where that promise is refused, so the chains read the shapes the
    // host can actually arrive with (5, 8).
    const environments: Record<string, undefined | { moduleGraph?: EnvironmentModuleGraph }> | undefined =
      dev?.environments;
    const graph = environments?.ssr?.moduleGraph;
    if (!graph) {
      return;
    }
    for (const module of graph.getModulesByFile(path.resolve(file)) ?? []) {
      graph.invalidateModule(module, undefined, undefined, true);
    }
    for (const id of [ROUTES_MODULE, SERVER_ROUTES_MODULE, COMPONENTS_MODULE]) {
      const module = graph.getModuleById(id);
      if (module) {
        graph.invalidateModule(module, undefined, undefined, true);
      }
    }
  };

  return {
    /** For tooling: `lint` packages and tests compile a template the same way the build does. */
    api: {
      mote: {
        attachedCss,
        compile,
        componentFolders,
        /** The registry the components folder is, and the tags it gives them (1.8). */
        componentsSource,
        criticalCss,
        globalCss,
        parseTemplate,
        /** Forget cached templates, the route scan, the scope table and the shared language service (5). */
        reset(): void {
          cache.clear();
          scopes = null;
          componentCache = null;
          invalidateTypecheck();
        },
        /** The table the folder layout describes, and the module it turns into (4, 5). */
        routeEntries,
        routesSource,
        scopeAttribute,
        scopedCss(code: string, file: string): string {
          const scope = hasStyles() ? scopeIndex().of(file) : null;
          return scope === null ? code : scopeCss(code, scope, { file: toDisplayPath(file, root) });
        },
        /** The marker one module carries, and its stylesheet with that marker on every selector (7.1). */
        styleScope: (file: string): null | string => (hasStyles() ? scopeIndex().of(file) : null),
        /** The collector module of 7.4, and the sheets every document inlines (7.2, 7.4). */
        stylesSource,
      },
    },

    closeBundle() {
      cache.clear();
      disposeTypecheck();
    },

    configResolved(config) {
      root = options.root ?? config.root;
      ({ isProduction } = config);
    },

    configureServer(server) {
      dev = server;
    },
    enforce: 'pre',

    /**
     * A page that changed is the table's business, not the document's (8).
     *
     * The browser has no acceptor for a `.html` module — a dynamic import is not something a module can be
     * told to re-run — so Vite's own answer to an edit under the pages folder is a full reload, and the value
     * of every signal on the page goes with it. Returning the virtual table instead makes that module run
     * again, and it is the module that knows how to put the page back with its state (5, 8).
     *
     * Two kinds of file keep Vite's answer. A stylesheet it patches into the document on its own (7.4), and a
     * folder's `index.server.ts` changes what the next request says rather than what the page in front of the
     * reader is — the render re-reads it per request and nothing in the browser imports it (6).
     */
    handleHotUpdate({ file, modules, server, timestamp }) {
      // Every bail answers `undefined`, never `[]`: the empty list is Vite's «this plugin stopped the update»,
      // while no answer at all leaves the decision to the rest of the chain (8).
      if (isProduction) {
        return undefined;
      }
      const at = normalizeId(file);
      if (!at || !isOwnedFile(at) || !isModuleFile(at)) {
        return undefined;
      }
      if (/(?:\.css|\.server\.tsx?)$/.test(at)) {
        return undefined;
      }
      const table = server.moduleGraph.getModuleById(ROUTES_MODULE);
      // No table in the browser's graph is a project that never imported one: nothing here to hand the update to.
      if (!table) {
        return undefined;
      }
      // Mark the page's own modules with this change's timestamp: the freshness of the page list is not the only
      // thing a rebuilt table carries — its imports have to name the modules as they are now, and Vite writes the
      // timestamp into a specifier only for a module it still counts as pending (8).
      for (const mod of modules) {
        server.moduleGraph.invalidateModule(mod, undefined, timestamp, true);
      }
      server.moduleGraph.invalidateModule(table, new Set(modules), timestamp, true);
      return [table];
    },

    load(id) {
      if (id === STYLES_MODULE) {
        return stylesSource();
      }
      // A sheet is a browser's file: the registry of the ssr environment registers tags and stops there (7.4, 8).
      if (id === COMPONENTS_MODULE) {
        return componentsSource(!isSsrRequest(this));
      }
      if (options.routes === false) {
        return null;
      }
      if (id === ROUTES_MODULE) {
        return routesSource('client');
      }
      if (id === SERVER_ROUTES_MODULE) {
        return routesSource('server');
      }
      return null;
    },
    name: 'mote',

    resolveId(id, importer, hook) {
      if (id === ROUTES_ID || id === SERVER_ROUTES_ID) {
        if (options.routes === false) {
          return null;
        }
        return id === ROUTES_ID ? ROUTES_MODULE : SERVER_ROUTES_MODULE;
      }
      if (id === STYLES_ID) {
        return STYLES_MODULE;
      }
      if (id === COMPONENTS_ID) {
        return COMPONENTS_MODULE;
      }
      // A folder named `[slug]` is asked for as `%5Bslug%5D`: the id the rest of this hook reasons about is
      // the one on disk, and it is the one handed back (8).
      const target = decodedRequest(id, root) ?? id;
      // A page's server module reached from browser code is the one mistake the convention cannot see for
      // itself: the table would work, the build would pass, and the database would be in the bundle (6).
      if (isServerModule(target) && isClientRequest(this, hook)) {
        throw new MoteError('E_SERVER_MODULE_IN_CLIENT', {
          detail: importer ? `imported by ${toDisplayPath(path.resolve(importer), root)}` : 'imported from an entry',
          path: target,
        });
      }
      return target === id ? null : target;
    },

    transform(code, id) {
      const sheet = hasStyles() ? cssRequest(id) : null;
      if (sheet) {
        const scope = scopeIndex().of(sheet);
        // A stylesheet the convention does not own is the project's own CSS, and it goes through untouched (7.2).
        if (scope === null) {
          return null;
        }
        return { code: scopeCss(code, scope, { file: toDisplayPath(sheet, root) }), map: null };
      }
      const file = htmlRequest(id);
      if (!file) {
        return null;
      }
      const info = compile(file, code, options.keepComments ?? !isProduction);
      if (info.diagnostics.length > 0) {
        throw templateError(info);
      }
      return { code: describe(info, hasStyles() ? scopeIndex().of(file) : null), map: null };
    },

    transformIndexHtml: {
      handler(html, ctx) {
        const file = ctx.filename ? normalizeId(ctx.filename) : path.join(root, ctx.path.replace(/^\//, ''));
        const info = compile(file, html, options.keepComments ?? !isProduction);
        if (info.diagnostics.length > 0) {
          throw templateError(info);
        }
        return writeServedMarkup(info, hasStyles() ? scopeIndex().of(file) : null);
      },
      order: 'pre',
    },

    watchChange(id) {
      const file = normalizeId(id);
      if (!file) {
        return;
      }
      cache.delete(file);
      invalidateTypecheck(file);
      // A component folder appearing or going is a tag every template's answer depends on (1.8).
      if (isUnderPages(file, path.join(root, componentsDir()))) {
        componentCache = null;
      }
      // A page added, renamed or removed changes the table, not just one module (5).
      if (dev && isOwnedFile(file)) {
        for (const id of [ROUTES_MODULE, SERVER_ROUTES_MODULE, COMPONENTS_MODULE]) {
          const module = dev.moduleGraph.getModuleById(id);
          if (module) {
            dev.moduleGraph.invalidateModule(module);
          }
        }
        // A sheet appearing or disappearing is the collector's list, and the list is baked into its module (7.4).
        if (isAttachedFile(file)) {
          const module = dev.moduleGraph.getModuleById(STYLES_MODULE);
          if (module) {
            dev.moduleGraph.invalidateModule(module);
          }
        }
        dropSsrGraph(file);
      }
      // A folder's server module is in no browser's graph, so nothing would tell the page that its data is
      // older than the file just saved. It is asked to come back rather than left to show an answer nobody
      // wrote any more — and the document that arrives carries the snapshot the render took (6, 8).
      if (dev && isOwnedFile(file) && /\.server\.tsx?$/.test(file)) {
        dev.ws.send({ data: { file: toDisplayPath(file, root) }, event: 'mote:reload', type: 'custom' });
      }
    },
  };
}

function normalizeId(id: string): string {
  return path.resolve(id.split('?')[0] ?? id);
}

/**
 * The markup and logic files under a folder, as root-relative posix paths (4, 6).
 *
 * The convention needs all three in one list: `collectRouteFiles` pairs `index.html` with `index.client.ts` and
 * `index.server.ts` only when they are there, so a scan that returned markup alone would silently drop every
 * page's state and every page's data. A stray `.ts` next to a page is nobody's route and is not collected.
 */
function pageFiles(dir: string, prefix: string): string[] {
  if (!existsSync(dir)) {
    return [];
  }
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const file = `${prefix}/${entry.name}`;
    if (entry.isDirectory()) {
      out.push(...pageFiles(path.join(dir, entry.name), file));
    } else if (entry.isFile() && /(?:\.html|\.css|\.(?:client|server)\.ts)$/.test(entry.name)) {
      out.push(file);
    }
  }
  return out.sort();
}

/**
 * The sheets an author names under a folder, as root-relative posix paths (7.2, 7.4).
 *
 * Names and not an option, so a deleted sheet stops being collected on its own. Two marks are read this way:
 * a project's global sheet (`src/global.css`) and a sheet asked to be inlined everywhere (`card.critical.css`),
 * which is the choice 7.2 leaves to the author.
 */
function sheetsUnder(dir: string, prefix: string, named: (name: string) => boolean): string[] {
  if (!existsSync(dir)) {
    return [];
  }
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const file = `${prefix}/${entry.name}`;
    if (entry.isDirectory()) {
      out.push(...sheetsUnder(path.join(dir, entry.name), file, named));
    } else if (entry.isFile() && named(entry.name.toLowerCase())) {
      out.push(file);
    }
  }
  return out.sort();
}

// --- diagnostics ----------------------------------------------------------------------------------

/**
 * One error for one template, positioned at the first diagnostic.
 *
 * The remaining diagnostics travel in `details`, because a build stops at the first throw and the author
 * still needs to see the whole file's worth of problems after fixing it.
 */
function templateError(info: TemplateInfo): MoteError {
  const first = info.diagnostics[0];
  if (!first) {
    throw new MoteError('E_INTERNAL', { stage: 'template-error-without-diagnostic' });
  }
  const details = {
    count: info.diagnostics.length,
    file: info.parsed.file,
    others: info.diagnostics
      .slice(1)
      .map((diagnostic) => `${diagnostic.code}@${diagnostic.start}: ${diagnostic.detail}`),
  };
  const error = new MoteError(first.code, details);
  const position = lineColumn(info.parsed.source, first.start);
  Object.assign(error, {
    frame: frame(info.parsed.source, first),
    id: info.file,
    loc: { column: position.column, file: info.parsed.file, line: position.line },
    plugin: 'mote',
  });
  return error;
}

function toDisplayPath(file: string, root: string): string {
  const relative = path.relative(root, file);
  return relative && !relative.startsWith('..') ? relative.replaceAll('\\', '/') : file.replaceAll('\\', '/');
}

/**
 * The document as the browser should see it.
 *
 * Spans of the original text, not a serializer: whatever survived parsing reaches the client byte for
 * byte. Comments are already out of the tree when 2.12 drops them, which is the whole reason the
 * document is rebuilt rather than returned as read — slicing the source would keep them in.
 *
 * A document that is a module's own markup carries the scope marker in its start tags, the same place the
 * descriptor puts it, so a page served directly and a page rendered through a route paint alike (7.1).
 */
function writeServedMarkup(info: TemplateInfo, scope: null | string): string {
  const { source } = info.parsed;
  const attr = scope === null ? null : scopeAttribute(scope);
  const marker = scope === null ? null : scopeMarker(scope);
  const out: string[] = [];
  const walk = (nodes: readonly TemplateNode[]): void => {
    for (const node of nodes) {
      if (node.kind !== 'element') {
        out.push(source.slice(node.start, node.end));
        continue;
      }
      const head = source.slice(node.start, node.startTagEnd);
      const at = attr === null ? null : markOffset(node, attr);
      out.push(at === null || marker === null ? head : `${head.slice(0, at)} ${marker}${head.slice(at)}`);
      walk(node.children);
      if (node.endTagStart >= 0) {
        out.push(source.slice(node.endTagStart, node.end));
      }
    }
  };
  walk(info.parsed.nodes);
  return out.join('');
}

// The template module is part of this entry's surface: a project that imports the plugin also wants
// `parseTemplate` for its own tooling, and `@mote-js/core/template` is not a published subpath.
export {
  collectExpressions,
  eventAttributes,
  extractInterpolations,
  FOREIGN_TAGS,
  hasInterpolation,
  isCustomElementName,
  isKnownDomAttribute,
  isTwoWayBinding,
  KNOWN_DIRECTIVES,
  NATIVE_TAGS,
  parseForValue,
  parseSignalPath,
  parseTemplate,
  RAW_TEXT_TAGS,
  readSingleExpression,
  unescapeBraces,
  VOID_TAGS,
} from '../template/index.js';
export {
  buildApp,
  buildConfigs,
  buildStyles,
  DEFAULT_OUT_DIR,
  DEFAULT_SERVER_ENTRY,
  prerenderApp,
  readManifest,
} from './build.js';
export { generateComponentsModule, scanComponents } from './components.js';
export { createStyleCollector, createStyleReader } from './critical.js';
export { createDevServer } from './dev.js';
export {
  buildAppPlugins,
  DEFAULT_ENTRY,
  isModuleRequest,
  loadVite,
  mergeConfig,
  resolveAppRoot,
  resolveEntryFile,
  resolveEntryUrl,
  toPosixPath,
} from './runtime.js';
export {
  createScopeIndex,
  isGlobalCss,
  markTemplate,
  SCOPE_PREFIX,
  scopeAttribute,
  scopeCss,
  scopeMarker,
  scopeSelector,
  styleScope,
} from './styles.js';
export { CONTRACT_KEYS, isDeclarableName, SCOPE_PRELUDE } from './template-scope.js';
export {
  disposeTypecheck,
  invalidateTypecheck,
  resolveLogicFile,
  toVirtualPath,
  typecheckTemplate,
} from './typecheck.js';

export type {
  ExpressionRef,
  ExpressionRole,
  ForDirective,
  Interpolation,
  InterpolationIssue,
  InterpolationResult,
  ParsedTemplate,
  ParseOptions,
  TemplateAttribute,
  TemplateComment,
  TemplateDeclaration,
  TemplateDiagnostic,
  TemplateDirectives,
  TemplateElement,
  TemplateNode,
  TemplateText,
} from '../template/index.js';
export type {
  AppManifest,
  BuildOptions,
  BuildPasses,
  BuildResult,
  ManifestChunk,
  ReadManifestOptions,
  SsgOptions,
  SsgResult,
} from './build.js';
export type { ComponentFolder, ComponentScanOptions } from './components.js';
export type { StyleCollector, StyleCollectorOptions, StyleInput } from './critical.js';
export type { DevOptions, MoteDev } from './dev.js';
export type { AppOptions } from './runtime.js';
export type { ScopeIndex, ScopeIndexOptions } from './styles.js';
export type { TypecheckOptions, TypecheckResult, TypecheckSkip } from './typecheck.js';
