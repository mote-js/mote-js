/**
 * The route table: files to entries, entries to components (4).
 *
 * Three jobs live here, none of which needs a bundler or a document:
 *
 * - `collectRouteFiles` reads the file convention — a list of paths in, a table out. It is a function over
 *   strings rather than a directory walk so a test can hand it the same shape the build found;
 * - `generateRoutesModule` writes the `mote:routes` source the Vite plugin serves, and keeps every route
 *   behind a dynamic import so the bundler splits it into a chunk of its own;
 * - `routeComponent` / `resolveComponent` turn a folder's two modules into the one object the renderer
 *   wants, and do the outlet and head bookkeeping a matched chain needs before anything is drawn.
 *
 * The convention itself (4): a folder is one path, and its own page is always `index.html`; a folder named
 * `[slug]` binds `slug`, and `layout.html` wraps the folder and everything below it until a deeper folder
 * names its own. A second markup name in a folder routes to nothing and is refused rather than ignored.
 *
 * One wrapper sits outside that rule: a `layout.html` in the folder *above* the pages folder — `src/layout.html`
 * beside `src/pages` — is the site shell. It is not a path, it wraps every url in the table, and it is the level
 * an author reaches for when the pages root's own `layout.html` should mean its folder rather than the site.
 */

import { MoteError } from '../err-code/index.js';
import { asComponent, type Component, type ComponentDefinition, type Members } from '../renderer/component.js';
import { outletSite } from '../renderer/instructions.js';
import { buildLevelProps, type LevelExtras, type RouteLevel, type RouteSource } from './matcher.js';

import type { ParsedTemplate } from '../template/parse.js';

/** The two markup files one folder may own, once the scan has read them (4). */
type Folder = { layout: null | RouteModules; own: null | RouteModules };

/** A matched level with its component resolved and its props decided — the unit both interpreters render (5). */
export type ResolvedLevel = {
  readonly component: Component;
  readonly level: RouteLevel;
  readonly props: Members;
};

export type RouteFileEntry = {
  /** The template the entry came from, for a message an author can find. */
  readonly file: string;
  readonly layout: null | RouteModules;
  readonly page: null | RouteModules;
  readonly path: string;
  /** The site shell above the pages folder, carried by the entry at `/` because every chain passes through it (4). */
  readonly shell: null | RouteModules;
};

export type RouteFileOptions = {
  /** The layout file of a folder. Default `layout.html`. */
  layoutFile?: string;
  /** Folder the scan started from, posix. Default `src/pages`. */
  pagesDir?: string;
  /**
   * The site shell, as a root-relative file name (4). Default: the same `layoutFile` one folder above
   * `pagesDir` — `src/layout.html` for the conventional `src/pages`. `false` is a project that wants one
   * wrapper and not two.
   */
  shellFile?: false | string;
};

/** What a chain says belongs in `<head>` (5). */
export type RouteHead = {
  /** Head markup, the page's own pieces first: a document takes the first `<title>` it sees. */
  readonly html: string;
  readonly title: null | string;
};

/** One template and the files that belong to it, as module ids the generated code can import. */
export type RouteModules = {
  readonly logic: null | string;
  /** The folder's server module (`index.server.ts`): its `load`, and the `middleware` it may export (6). */
  readonly server: null | string;
  /**
   * The folder's stylesheet (`index.css`), which belongs to this template and to no other (1.1, 7).
   *
   * The build scopes it by the same folder name (7.1), so a route that never renders never asks for it.
   */
  readonly style: null | string;
  readonly template: string;
};

/**
 * One of the three roles a folder's markup plays in a record, and the field names its role writes (4).
 *
 * The page is the odd one: its fields carry the bare names the matcher reads (`component`, `server`, `loader`,
 * `style`), while a wrapper's are prefixed with the role that owns them.
 */
type RouteRole = {
  readonly loaderKey: string;
  readonly own: 'layout' | 'page' | 'shell';
  readonly serverKey: string;
  readonly styleKey: string;
  readonly viewKey: string;
};

export type RoutesModuleOptions = {
  /** The package the generated module imports its helpers from. */
  from?: string;
  /**
   * Let the module take a page edit itself instead of costing the document a reload (8). Default off.
   *
   * On is how the dev client table is written: the module accepts updates to itself and hands its records to
   * the router that is already showing the page, which is the only way signal values survive a template
   * change. Off everywhere else — a build has no watcher to answer, and a server has no page to remount.
   */
  hot?: boolean;
  /**
   * Name the server modules of the folders that have one (6). Default on.
   *
   * Off is how the client table is written: a `*.server.ts` referenced from the browser is a database import
   * waiting to be bundled, so the client's entries carry no loader at all (5).
   */
  loaders?: boolean;
  /** Turns a file path into an import specifier; the plugin passes ids rooted at the project (4). */
  resolve?: (file: string) => string;
  /**
   * Specifiers the module imports for what they do rather than for what they export (1.8).
   *
   * One use today, and it is the reason the field is here: the component registry. A template resolves the tags
   * it names while it renders, so the module that hands a router its table is the one that has to guarantee the
   * registry ran — a table read by an entry that remembered to import both is a table that can forget.
   */
  setup?: readonly string[];
  /**
   * Stylesheets the module imports for their side effect, one file per document (7.2, 7.4).
   *
   * The sheets the conventions say every page wears — named `global.css`, named `.critical.css` — belong to no
   * route, so no route's lazy import would ever pull them in. Naming them here puts them in the chunk the table
   * is in, which is the entry's, and that is what lets a build inline them without reading the source again.
   */
  sheets?: readonly string[];
  /**
   * Put each folder's stylesheet behind the third import of `routeView` (7). Default on.
   *
   * Off is how the server table is written: a render needs the sheet's *name* to write `<head>`, and pulling
   * the file itself into the server's module graph says nothing about the document — a stylesheet is the
   * browser's to compile, and a dev server has no CSS pipeline behind a render (8).
   */
  styles?: boolean;
};

/** What a `.html` module reaches the generated table with: the descriptor of step 3, or plain markup. */
export type TemplateModule =
  | null
  | ParsedTemplate
  | string
  | undefined
  | { ast?: ParsedTemplate; file?: string; source?: string };

/** The wrapper a folder names for itself and for everything below it (4). Exported: the plugin spells its shell name from it. */
const DEFAULT_LAYOUT_FILE = 'layout.html';

const DEFAULTS = { layoutFile: DEFAULT_LAYOUT_FILE, pagesDir: 'src/pages' } as const;

const ESCAPED = new Map([
  ["'", '&#39;'],
  ['"', '&quot;'],
  ['&', '&amp;'],
  ['<', '&lt;'],
  ['>', '&gt;'],
]);

const ROLES = [
  { loaderKey: 'shellLoader', own: 'shell', serverKey: 'shellServer', styleKey: 'shellStyle', viewKey: 'shell' },
  { loaderKey: 'layoutLoader', own: 'layout', serverKey: 'layoutServer', styleKey: 'layoutStyle', viewKey: 'layout' },
  { loaderKey: 'loader', own: 'page', serverKey: 'server', styleKey: 'style', viewKey: 'component' },
] as const satisfies readonly RouteRole[];

/**
 * The mark a template import carries (4, 8).
 *
 * To a bundler a bare `.html` is a page of the site: it runs its own html pipeline over whatever the module
 * holds, which for us is generated code, and that pipeline reads markup. The query is the polite way to say
 * what this import is — a template descriptor, not a document to write out — and it survives a dev server's
 * own `?import` beside it.
 */
const TEMPLATE_MARK = '?mote-template';

/**
 * A layout with something below it has to have a hole to put it in (2.13).
 *
 * Checked before the render rather than after: an outlet-less layout renders a beautiful shell with no page
 * in it, and the author finds out from a bug report instead of from a build.
 */
export function assertOutlets(levels: readonly ResolvedLevel[]): void {
  for (let i = 0; i < levels.length - 1; i += 1) {
    const { component, level } = levels[i]!;
    if (outletSite(component) !== null) {
      continue;
    }
    throw new MoteError('E_LAYOUT_NO_OUTLET', {
      detail: `the ${level.kind} at "${level.path}" has no m-outlet, and a level below it needs one`,
      file: level.file,
      path: level.path,
    });
  }
}

/**
 * The shell onto the entry at `/`: every chain passes through that entry, so it is the one that can wear it (4).
 *
 * A shell and no page at the root gives the same answer a folder holding only a layout gives for its own path —
 * the wrapper alone, with nothing inside it yet.
 */
function attachShell(entries: RouteFileEntry[], shell: null | RouteModules): void {
  if (shell === null) {
    return;
  }
  const at = entries.findIndex((entry) => entry.path === '/');
  if (at >= 0) {
    entries[at] = { ...entries[at]!, shell };
    return;
  }
  entries.unshift({ file: shell.template, layout: null, page: null, path: '/', shell });
}

/**
 * The table the file list describes (4).
 *
 * A folder contributes one entry: its `layout.html`, its `index.html`, or both — the two are one path, and
 * two entries claiming it would be a duplicate. Any other markup name in the folder routes to nothing: the
 * page of a path lives in a folder of its own (`about/index.html`, never `about.html`), which is what lets
 * `layout.html` mean one thing everywhere.
 *
 * The shell is the exception the sentence above is about: it is `layout.html` too, but one folder above, and
 * it is not a path. It goes onto the entry at `/`, which is the level every chain already passes through (4).
 */
export function collectRouteFiles(files: readonly string[], options: RouteFileOptions = {}): RouteFileEntry[] {
  const { layoutFile, pagesDir, shellFile } = { ...DEFAULTS, ...options };
  const root = pagesDir.replace(/\/+$/, '');
  const html = files.filter((file) => file.endsWith('.html')).sort();
  const present = new Set(files);
  const layoutBase = layoutFile.slice(0, -'.html'.length);
  const shell = readShell(present, root, layoutFile, shellFile);

  const folders = new Map<string, Folder>();

  for (const file of html) {
    const relative = file.startsWith(`${root}/`) ? file.slice(root.length + 1) : null;
    if (relative === null) {
      continue;
    }
    const slash = relative.lastIndexOf('/');
    const dir = slash < 0 ? '' : relative.slice(0, slash);
    const base = (slash < 0 ? relative : relative.slice(slash + 1)).slice(0, -'.html'.length);
    const folderKey = dir;
    const folder = folders.get(folderKey) ?? { layout: null, own: null };
    folders.set(folderKey, folder);
    const modules: RouteModules = {
      logic: findLogic(file, present),
      server: findServer(file, present),
      style: findStyle(file, present),
      template: file,
    };
    if (base === layoutBase) {
      folder.layout = modules;
      continue;
    }
    if (base === 'index') {
      folder.own = modules;
      continue;
    }
    // Dropping the file quietly would leave the author looking at markup the build never reads, and the
    // obvious guess — a route named after the file — is the collision `layout.html` exists to avoid.
    throw new MoteError('E_ROUTE_FILE_NAME', {
      detail: `${dir === '' ? '' : `${dir}/`}${base}.html: a folder routes its index, so this page wants a folder named ${base}`,
      file,
    });
  }

  const entries = toEntries(folders);
  attachShell(entries, shell);
  return dedupe(entries);
}

/** Two files that mean one path (`about/index.html` twice) are an authoring mistake (4). */
function dedupe(entries: readonly RouteFileEntry[]): RouteFileEntry[] {
  const seen = new Map<string, string>();
  for (const entry of entries) {
    const earlier = seen.get(entry.path);
    if (earlier) {
      throw new MoteError('E_ROUTE_DUPLICATE', {
        detail: `both ${earlier} and ${entry.file} map to it`,
        path: entry.path,
      });
    }
    seen.set(entry.path, entry.file);
  }
  return [...entries].sort((a, b) => a.path.split('/').length - b.path.split('/').length || (a.path < b.path ? -1 : 1));
}

function escapeAttr(text: string): string {
  return text.replaceAll(/[&<>"']/g, (ch) => ESCAPED.get(ch) ?? ch);
}

function escapeText(text: string): string {
  return text.replaceAll(/[&<>]/g, (ch) => ESCAPED.get(ch) ?? ch);
}

/** A folder's markup, and the module that gives it behaviour (1.1, 4). */
function findLogic(templateFile: string, present: ReadonlySet<string>): null | string {
  const candidate = `${templateFile.slice(0, -'.html'.length)}.client.ts`;
  return present.has(candidate) ? candidate : null;
}

/** The same folder's server module, which the client table never mentions (6). */
function findServer(templateFile: string, present: ReadonlySet<string>): null | string {
  const candidate = `${templateFile.slice(0, -'.html'.length)}.server.ts`;
  return present.has(candidate) ? candidate : null;
}

/**
 * And its stylesheet, named by the same convention and scoped by the same folder (7).
 *
 * `index.critical.css` is the same module's sheet asking to be inlined instead of linked (7.2, 7.4), so it is
 * found by the same lookup: a route that renders must carry its own styles however they reach the document.
 * Exported because a component folder is the same module with a different job, and its sheet is found by the
 * same two names (1.8).
 */
export function findStyle(templateFile: string, present: ReadonlySet<string>): null | string {
  const base = templateFile.slice(0, -'.html'.length);
  const plain = `${base}.css`;
  if (present.has(plain)) {
    return plain;
  }
  const critical = `${base}.critical.css`;
  return present.has(critical) ? critical : null;
}

/**
 * The source of `mote:routes` (4).
 *
 * Every module behind an entry arrives through a dynamic import, so a route the visitor never reaches never
 * enters the initial chunk. Markup and logic are two files and one component (1.1), which is what
 * `routeComponent` exists to pair: the table would otherwise be a list of halves.
 *
 * A server module is not paired with anything: it arrives whole under the entry's `loader`, and `runLoader` in
 * `src/server` is the only reader of it (6). The client table says the same thing one level down: a folder with
 * a server module gets `server: true`, a boolean the navigator can ask about and a bundler cannot import (8.5).
 */
export function generateRoutesModule(entries: readonly RouteFileEntry[], options: RoutesModuleOptions = {}): string {
  const resolve = options.resolve ?? ((file: string) => file);
  const from = options.from ?? '@mote-js/core';
  const hasLoaders = options.loaders !== false;
  const hasStyles = options.styles !== false;
  const hot = options.hot === true;
  const lines: string[] = [
    '// Generated by @mote-js/core/vite from the files under src/pages.',
    '// Editing this file changes nothing: the route table is the folder layout (4).',
  ];
  // First, and for its side effect alone: by the time a record of this table is awaited, the tags its markup
  // names already have definitions behind them (1.8).
  for (const setup of options.setup ?? []) {
    lines.push(`import '${setup}';`);
  }
  // The same argument for CSS: the table is imported by the module that starts the router, so a sheet listed
  // here is in the document before the first route resolves (7.2, 7.4).
  for (const sheet of options.sheets ?? []) {
    lines.push(`import '${toImportId(resolve(sheet))}';`);
  }
  lines.push(
    `import { ${hot ? 'hotRoutes, ' : ''}routeComponent } from '${from}';`,
    '',
    '// Markup and logic are two modules of one folder (1.1); a missing logic file is a page with no state.',
    "// The third import is the folder's stylesheet (7): its value is dropped on purpose, because waiting for",
    "// it is the whole point — a route's CSS is in the document before its first element is mounted (7.4).",
    'const routeView = (template, logic, style) => Promise.all([template(), logic ? logic() : null, style ? style() : null])',
    '  .then(([markup, behaviour]) => routeComponent(markup.default ?? markup, behaviour && behaviour.default));',
    '',
    'export const routes = [',
  );

  for (const entry of entries) {
    lines.push(...recordLines(entry, hasLoaders, hasStyles, resolve));
  }
  lines.push('];', '', 'export default routes;');
  if (hot) {
    lines.push(
      '',
      '// A page is a dependency of this module, and a dynamic import is nothing a browser can be told to',
      '// re-run: without a boundary here a page edit reloads the document, and every signal value on the page',
      '// goes with it. Accepting makes this the module that runs again, and the run below is what tells the',
      '// router that is already showing the page what the new table says (8).',
      'if (import.meta.hot) {',
      '  import.meta.hot.accept();',
      '  const again = () => location.reload();',
      "  import.meta.hot.on('mote:reload', again);",
      "  import.meta.hot.dispose(() => import.meta.hot.off('mote:reload', again));",
      '}',
      '// A loader was re-read, not re-mounted: its data comes from a document request, so this one is asked (6, 8).',
      '// On the first run there is no router yet: the entry imports this module before it builds one (5).',
      'hotRoutes(routes);',
    );
  }
  lines.push('');
  return lines.join('\n');
}

function importer(modules: RouteModules, resolve: (file: string) => string): string {
  return `() => import('${toImportId(resolve(modules.template))}${TEMPLATE_MARK}')`;
}

/** A server module getter: `() => import('…')`, which `resolveServerModule` reads `load` out of (6). */
function importerModule(file: string, resolve: (file: string) => string): string {
  return `() => import('${toImportId(resolve(file))}')`;
}

function importLogic(modules: RouteModules, resolve: (file: string) => string): string {
  if (modules.logic === null) {
    return 'null';
  }
  return `() => import('${toImportId(resolve(modules.logic))}')`;
}

/** The folder's stylesheet, behind the same getter shape (7). */
function importStyle(modules: RouteModules, resolve: (file: string) => string): string {
  if (modules.style === null) {
    return 'null';
  }
  return `() => import('${toImportId(resolve(modules.style))}')`;
}

function isComponentValue(value: unknown): value is Component {
  return Boolean(value) && typeof value === 'object' && typeof (value as Component).ast === 'function';
}

/** The template value a definition needs, from whichever shape the build handed over. */
function readMarkup(template: TemplateModule): ParsedTemplate | string {
  if (typeof template === 'string') {
    return template;
  }
  if (template && typeof (template as ParsedTemplate).nodes === 'object') {
    return template as ParsedTemplate;
  }
  if (template && typeof template === 'object') {
    const hinted = template as { ast?: ParsedTemplate; source?: string };
    if (hinted.ast) {
      return hinted.ast;
    }
    if (typeof hinted.source === 'string') {
      return hinted.source;
    }
  }
  throw new MoteError('E_TEMPLATE_MISSING', { component: 'route', detail: 'the route folder has no markup to render' });
}

/**
 * The shell's modules, `null` when the project has none (4).
 *
 * The name is the pages folder's parent rather than a second option to remember, and a file inside the pages
 * folder is not a shell at all: it is that folder's `layout.html`, and calling it both would wrap a chain
 * twice with one file.
 */
function readShell(
  present: ReadonlySet<string>,
  root: string,
  layoutFile: string,
  named: false | string | undefined,
): null | RouteModules {
  if (named === false) {
    return null;
  }
  const file = named ?? (root.includes('/') ? `${root.slice(0, root.lastIndexOf('/'))}/${layoutFile}` : layoutFile);
  if (file.startsWith(`${root}/`)) {
    return null;
  }
  if (!present.has(file)) {
    return null;
  }
  return {
    logic: findLogic(file, present),
    server: findServer(file, present),
    style: findStyle(file, present),
    template: file,
  };
}

/**
 * One record of the table: the three roles its folder plays, and the file the entry came from (4).
 *
 * Written as lines rather than as an object because the output is source text a person reads: a folder that
 * owns no layout says nothing about one, rather than naming `null`.
 */
function recordLines(
  entry: RouteFileEntry,
  hasLoaders: boolean,
  hasStyles: boolean,
  resolve: (file: string) => string,
): string[] {
  const lines: string[] = ['  {', `    path: ${JSON.stringify(entry.path)},`];
  for (const role of ROLES) {
    const modules = entry[role.own];
    if (modules) {
      lines.push(
        `    ${role.viewKey}: () => routeView(${importer(modules, resolve)}, ${importLogic(modules, resolve)}, ${hasStyles ? importStyle(modules, resolve) : 'null'}),`,
      );
    }
  }
  // The mark goes into both tables: it names the folder's server module without pointing at it, which is the
  // only way a client navigation learns a level has data to ask for while the module itself stays out of the
  // bundle (8.5). The loader line beside it is the server's half of the same fact.
  for (const role of ROLES) {
    const modules = entry[role.own];
    if (!modules?.server) {
      continue;
    }
    lines.push(`    ${role.serverKey}: true,`);
    if (hasLoaders) {
      lines.push(`    ${role.loaderKey}: ${importerModule(modules.server, resolve)},`);
    }
  }
  for (const role of ROLES) {
    const modules = entry[role.own];
    if (modules?.style) {
      lines.push(`    ${role.styleKey}: ${JSON.stringify(resolve(modules.style))},`);
    }
  }
  lines.push(`    file: ${JSON.stringify(entry.file)},`, '  },');
  return lines;
}

/**
 * A table entry's component, ready to render (5).
 *
 * A function is the lazy form the generated table uses: awaiting it is what code splitting asks for, and the
 * router does it before it touches the document so a chunk that fails to load leaves the old route standing.
 */
export async function resolveComponent(source: RouteSource): Promise<Component> {
  let value: unknown = typeof source === 'function' ? await (source as () => Promise<unknown>)() : source;
  if (value && typeof value === 'object' && !isComponentValue(value) && 'default' in value) {
    value = value.default;
  }
  if (typeof value === 'function') {
    value = await (value as () => Promise<unknown>)();
  }
  return asComponent(value as Component | ComponentDefinition);
}

/**
 * The chain, from url to renderable (4, 5).
 *
 * Props are `params` and `url` and whatever the project adds: both are plain props, so a navigation that
 * changes only them reaches the page as a write to two signals rather than as a new instance (5). Extra props
 * may be asked for per level, which is how one level's loaded data stays out of the layouts around it (6).
 */
export async function resolveLevels(
  levels: readonly RouteLevel[],
  url: string,
  extra?: LevelExtras,
): Promise<ResolvedLevel[]> {
  const out: ResolvedLevel[] = [];
  for (const level of levels) {
    const component = await resolveComponent(level.source);
    out.push({ component, level, props: buildLevelProps(level, { url }, extra) });
  }
  assertOutlets(out);
  return out;
}

/**
 * The component one route folder means (4).
 *
 * `index.html` is the markup, `index.client.ts` the logic, and the logic file's default export may already be
 * a built component — which is the case a test or a hand-written module reaches for. A definition gets the
 * template attached, because the markup lives in the file next to it rather than inside the object.
 */
export function routeComponent(template: TemplateModule, logic?: unknown): Component {
  if (isComponentValue(logic)) {
    // A component built by hand already carries its markup; one built without it — the usual `defineComponent`
    // sitting next to an `index.html` — gets the folder's, which is the point of the two-file module (1.1).
    if (logic.definition.template !== undefined) {
      return logic;
    }
    return asComponent({ ...logic.definition, template: readMarkup(template) });
  }
  const definition: ComponentDefinition =
    logic && typeof logic === 'object' ? { ...(logic as ComponentDefinition) } : {};
  if (!definition.template) {
    definition.template = readMarkup(template);
  }
  return asComponent(definition);
}

/**
 * The `head` member of every level, innermost first (5).
 *
 * A component may write it as a string of markup or as `{ title, ... }`, and as a function of its props when
 * the answer depends on the route. Layouts contribute below the page, because a page that names itself should
 * win over the shell that wraps it.
 */
export function routeHead(levels: readonly ResolvedLevel[]): RouteHead {
  const pieces: string[] = [];
  let title: null | string = null;
  for (const { component, props } of [...levels].reverse()) {
    const declared = component.definition.head;
    if (declared === undefined) {
      continue;
    }
    const value = typeof declared === 'function' ? declared(props) : declared;
    if (value === null) {
      continue;
    }
    if (typeof value === 'string') {
      pieces.push(value);
      const extracted = /<title>([^<]*)<\/title>/i.exec(value)?.[1] ?? null;
      if (extracted !== null && title === null) {
        title = extracted;
      }
      continue;
    }
    const fields = value;
    if (fields.title !== undefined && title === null) {
      ({ title } = fields);
    }
    const markup: string[] = [];
    if (fields.title !== undefined) {
      markup.push(`<title>${escapeText(fields.title)}</title>`);
    }
    if (fields.description !== undefined) {
      markup.push(`<meta name="description" content="${escapeAttr(fields.description)}">`);
    }
    if (fields.meta) {
      markup.push(fields.meta);
    }
    pieces.push(markup.join(''));
  }
  return { html: pieces.join(''), title };
}

/** The folder's own route path: `blog/[slug]` is `/blog/:slug`, and the pages root is `/` (4). */
function splitFolder(dir: string): string[] {
  return dir === '' ? [] : dir.split('/');
}

/**
 * One entry per folder that owns markup, shortest path first (4).
 *
 * A folder with only a `layout.html` still routes: it is the wrapper of everything below it, and the entry
 * that wears it has no page of its own.
 */
function toEntries(folders: Map<string, Folder>): RouteFileEntry[] {
  const entries: RouteFileEntry[] = [];
  for (const [dir, value] of [...folders].sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (!value.layout && !value.own) {
      continue;
    }
    const own = value.own ?? value.layout!;
    entries.push({
      file: own.template,
      layout: value.layout,
      page: value.own,
      path: toPattern(splitFolder(dir)),
      shell: null,
    });
  }
  return entries;
}

/** An import specifier a bundler and a dev server both read the same way: slashes, brackets encoded. */
function toImportId(id: string): string {
  return id.replaceAll('\\', '/').replaceAll('[', '%5B').replaceAll(']', '%5D').replaceAll("'", '%27');
}

/** `[slug]` in a folder name, `:slug` in the pattern the table carries (4). */
function toPattern(segments: readonly string[]): string {
  const mapped = segments.map((part) => (part.startsWith('[') && part.endsWith(']') ? `:${part.slice(1, -1)}` : part));
  return mapped.length === 0 ? '/' : `/${mapped.join('/')}`;
}

export { DEFAULT_LAYOUT_FILE };
