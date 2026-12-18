# @mote-js/core

Public package of the Mote JS framework: a lightweight web framework built on signals, with no
virtual DOM, an isomorphic renderer, file-based routing and SSR/SSG on Vite.

Modules live as folders inside the package (`src/signals`, `src/renderer`, `src/router`,
`src/server`, `src/vite`) and never surface on their own — the framework ships as this one package.
The toolchain beside it (`@mote-js/sort-core`, `@mote-js/eslint-plugin`, `@mote-js/stylelint-plugin`,
`@mote-js/conventions`) lives in sibling folders and reaches the registry as separate packages.

## Signals and error codes

The reactive core and the stable error identity:

```ts
import { signal, computed, effect, batch } from '@mote-js/core';

const first = signal(1);
const second = signal(2);
const sum = computed(() => first.get() + second.get());

const stop = effect(() => console.info(sum.get()));

batch(() => {
  first.set(10);   // one run for both writes; the effect never observes an intermediate value
  second.set(20);
});

stop.dispose();
```

API: `signal`, `computed`, `effect`, `batch`, `untrack`, `onCleanup`, `createScope`, `MoteError`,
`isMoteError`, `isMoteErrorCode`, `ERROR_MESSAGES` plus the `Signal`, `Computed`, `Effect`,
`Scope`, `Cleanup`, `Disposable`, `MoteErrorCode`, `MoteErrorDetails` types.

Change detection compares version numbers, so a computed that settles on the same value does not
wake its subscribers, and a cycle in the graph raises `E_CYCLE_DETECTED` instead of overflowing
the stack. Branch on `err.code`: the codes are stable, the wording is not.

## `@mote-js/core/vite`: the build plugin

```ts
// vite.config.ts
import { motePlugin } from '@mote-js/core/vite';

export default {
  plugins: [
    motePlugin({
      /** Overrides the folder scan: tags registered by hand, from a package. Default: `src/components` (1.8). */
      components: ['my-card', 'blog-post'],
      /** `false` turns scoping off; by default a sheet beside a template is that template's scope (7). */
      styles: true,
      /** The site shell, named rather than defaulted: `false` is a project that wraps a document once (4). */
      shell: 'src/layout',
    }),
  ],
};
```

What the plugin does with a `.html` file:

- Parses it into an AST with exact spans: void tags accept both `<br>` and `<br />`, containers must be
  closed, and `<my-comp />` is an error rather than a guess. A kebab-case tag needs no registration to pass:
  the shape of the name is the whole rule, and what draws it is the registry's business, not the parser's
  (1.8). Markup rules are errors, not advice: an `m-for` with no `m-key` and a `<button>` with no `type` stop
  the build, because both change behaviour quietly rather than cosmetically (2.11).
- Interpolates `{expr}` in text and in attribute values. A literal brace is written `\{` or `\}`; a directive
  value is JS rather than a template, so `m-bind="{ class: 'card' }"` needs no escaping, and the contents of
  `<script>` and `<style>` are left alone. Markup carries no logic: a module's scripts live in
  `index.client.ts` and its styles in `index.css`.
- Type-checks every `{}` expression through the TypeScript Language Service, against the scope of the
  sibling `index.client.ts` (a default export is enough, `defineComponent` is not required). Template
  control flow is mirrored into the generated file, so `m-if="author"` narrows `author` for the reads
  below it. Diagnostics come back positioned in the `.html` file, with the text the author wrote.
- Reports problems as `MoteError`: branch on `err.code` (`E_UNKNOWN_TAG`, `E_INVALID_DIRECTIVE`,
  `E_TEMPLATE_TYPE_ERROR`, …), and read `loc`/`frame` for the position.

`typescript` is an optional peer dependency (`>=5.4 <6`): the checker needs `createLanguageService`, which
the 7.x native port does not expose. Without it, structural rules still apply and expressions are left
unchecked (`skipped: 'unsupported-typescript'`).

## The renderer: markup on the server, attach on the client

Both halves read one render plan: `renderToString` emits markup with hydration anchors plus the state
the render used, and `mount` finds those anchors and binds effects to the nodes the server wrote.

```ts
import { defineComponent, mount, renderStateScript, renderToString, signal } from '@mote-js/core';

const notes = defineComponent({
  template: '<h1>{title}</h1><ul><li m-for="note of list" m-key="note.id">{note.text}</li></ul>',
  state: () => ({ title: signal('Notes'), list: [{ id: 'a', text: 'First' }] }),
});

// the server: a string and the state a hydrating client needs
function renderPage(): string {
  const { html, snapshot } = renderToString(notes);
  return `<div id="app">${html}${renderStateScript(snapshot)}</div>`;
}

// the browser: the same nodes, now live
mount(document.getElementById('app')!, notes);

export { renderPage };
```

- After `mount` the document is the parser's: no element and no text node was rebuilt. A write mutates only
  the nodes that read it, and an equal value writes nothing, so a caret inside a bound `value` stays put (2.3).
- The snapshot is exactly the state the render read, in the order it was read — the client's first value
  cannot disagree with the bytes on screen. What JSON cannot express (`Date`, `RegExp`, `Set`, `Map`,
  `BigInt`, `-0`, `undefined`) survives the round trip; a function or a self-reference raises
  `E_SNAPSHOT_UNSUPPORTED` rather than being dropped.
- `m-for` reconciles by `m-key`, not by index, so a key is required on the loop (`E_LOOP_WITHOUT_KEY`) and
  one key twice in a list is `E_INVALID_DIRECTIVE` (2.7).
- Events and two-way bindings belong to the client: the server writes no handler into the markup, and an
  inline string such as `onclick="count++"` is left untouched (2.6).
- `mount(target, component, props, { hydrate: false })` builds the document from nothing and emits what
  `renderToString` emits — that is the client-only page. Markup that does not match the component throws
  `E_HYDRATION_MISMATCH`; a missing target throws `E_MOUNT_TARGET`.

## The router: a file tree, a chain of levels, a diff between two of them

`mote:routes` — the module the plugin generates — sits on the same root import.

```text
src/layout.html             # the site shell: every document, above the pages root (4)
src/pages/
  index.html              # /
  about/
    index.html            # /about
  blog/
    layout.html           # wraps /blog and everything below it
    index.html            # /blog
    [slug]/
      index.html          # /blog/:slug
      index.client.ts     # that page's logic (1.1)
      edit/
        index.html        # /blog/:slug/edit
```

`layout.html` is the folder's layout, `[slug]` binds a parameter, and a folder is one entry: its layout and
its own page share a path. The page of a folder is always called `index.html` — a second markup name in one
folder is a build error (`E_ROUTE_FILE_NAME`) rather than a route nobody meant to add, and it is what lets
`layout.html` mean exactly one thing. The hierarchy is the path itself — the levels a url needs are the layout
of every prefix of it plus the page, outermost first, each drawn into the `m-outlet` of the one above (2.13).

The one file outside the folder rule is the site shell: a `layout.html` in the folder *above* the pages one, and
it is not a path. It is the level every chain begins with, drawn around whatever the pages root's own `layout.html`
does, which is where the chrome of the site lives when the home page is meant to be bare (4). Its neighbours are
read by the same names — `src/layout.client.ts`, `src/layout.server.ts`, `src/layout.css` — and that sheet is
scoped like any module's, because a `layout.html` lies beside it to carry the marker (7.2): globality is a name,
not a level, so the reset and the shared tokens belong in `src/global.css` while the shell's own frame stays a
scoped sheet. Naming a shell on a deeper entry is `E_ROUTE_SHELL`: the level is already in every chain, and a
second one would be the same wrapper twice. `shell: false` is a project that wants one wrapper and not two.

Components are read the same way, from the folder beside the pages one: `src/components/my-card/index.html`
is the tag `<my-card>`, `index.client.ts` next to it is its state, and a nested folder joins its names with a
dash (`src/components/ui/button` is `<ui-button>`). The generated `mote:components` registers them, the route
table imports that module before it is read, and a kebab-case tag no folder defines reaches the browser as a
custom element (1.8). Naming `components` in the plugin options replaces the scan — that is how a library
shipping from a package registers its own tags.

```ts
// the browser: the generated table, attached to the server's markup
import { createRouter } from '@mote-js/core';
import { routes } from 'mote:routes';

const router = createRouter({ routes });
await router.start({ container: document.getElementById('app')!, url: '/blog', state });
```

```ts
// the server: a url to a document
import { renderDocument, renderRoute } from '@mote-js/core';

const result = await renderRoute('/blog/hello-world', { routes });
// { html, snapshot, state, head, match, status }
renderDocument(result, { bodyAfter: '<script type="module" src="/src/index.ts"></script>' });
```

- Navigation is a diff of two chains, compared by what each level *is*. `/blog` → `/blog/post-1` leaves the blog
  layout mounted — the same element, the same text nodes, nothing re-rendered. `/blog/post-1` → `/blog/post-2`
  keeps the page instance too: `params` and `url` arrive as props, so a navigation is a write to two signals and
  only the bindings that read them touch the document.
- `<a href="/blog/post-1" m-link>` navigates without a reload. A modified click, a non-left button, an empty
  `href`, another origin and a path the table does not know stay with the browser, so a link the client cannot
  serve still reaches the server. From script: `navigate('/blog/post-2')`, or `{ replace: true }` for a redirect.
  `pushState`/`replaceState` carry `history.state`, and popstate navigates back through the same diff.
- The scroll position resets when the chain changes shape, not when its parameters do; a hash on the page that
  is already open is scrolled into view. `{ scroll: false }` opts out, as `{ listen: false }` does for popstate.
- An entry may name a component as a promise, and `mote:routes` writes every route that way, so a page nobody
  opens never enters the initial chunk. The router awaits it before it touches the document, which leaves the
  old route standing when a chunk fails instead of an empty outlet.
- `head` on a page or a layout is markup or `{ title, description, meta }`, or a function of props when the answer
  depends on the route. The page speaks before the shells around it, and the first `<title>` of a document wins.
- A folder's `index.server.ts` leaves one trace in the client's table: `server` on the page, `layoutServer` on the
  layout. That mark, and not the presence of a loader, is what the router works from: a level whose params or query
  moved asks the target url for its data before anything is drawn — one request for the whole chain, merged into
  the map the document carried, the levels above still mounted. `{ dataUrl }` moves that answer somewhere else,
  `{ fetch: false }` turns asking off, and `router.refresh()` re-asks about the url on screen without touching the
  address bar.
- A refused question is not a blank page. No server, a 404, a host that answers the marked url with the document:
  `router.navigate()` resolves `false`, an `<a m-link>` click and a popstate hand the url to
  `location.assign`, and the browser loads the page the ordinary way. `start` never asks — the document the reader
  arrived on is already the answer for its url — so a static export and a server keep working from one client.
- `mutate(new FormData(form))` writes through the same url with the flag on it and shows what the answer says;
  `{ url, method, navigate, reset, state }` cover the rest. A `FormData` goes out untouched, because only the
  browser owns its multipart boundary, and a record of fields is urlencoded, which is the shape a
  `<form method="post">` of text inputs has. A write the server redirected is followed with `replace: true`, so
  the back button cannot replay it; a write that never reached the server, or came back refused, is
  `E_MUTATE_FAILED` rather than a redraw of the old page.
- Mistakes in the table are errors, not empty pages: `E_ROUTE_DUPLICATE` for two entries on one path,
  `E_ROUTE_PARAM_CONFLICT` for one parameter name at two depths of a chain, `E_LAYOUT_NO_OUTLET` for a layout
  with a level below it and no `m-outlet` to put it in, `E_ROUTE_NOT_FOUND` for a url the table has nothing for
  (`{ strict: false }` answers `status: 404` instead).

```ts
// one handler for a form, and the page the server says comes after it
import { mutate } from '@mote-js/core';

// <form method="post" action="/notes" onsubmit="{(e) => { e.preventDefault(); save(new FormData(e.target)); }}">
export async function save(form: FormData): Promise<void> {
  await mutate(form);        // writes through the loader, then draws the answer
}
```

## The server script: `load`, middleware, and one `Response` per request

Everything here lives on the `@mote-js/core/server` import, alongside the `mote:routes/server` module
the plugin generates.

```text
src/pages/blog/[slug]/
  index.html          # markup
  index.client.ts     # logic
  index.server.ts     # load, and maybe middleware — server code, never in the client graph
src/pages/blog/layout.server.ts   # a layout feeds itself
```

```ts
// src/pages/blog/[slug]/index.server.ts
import { defineLoader, redirect } from '@mote-js/core/server';
import { db } from '../../../db';

const load = defineLoader(async ({ params }) => {
  const post = await db.findPost(params.slug);
  if (!post) {throw redirect('/blog');}
  return { post };              // this level's props.data
});

export { load };                // the name the table looks for — every module exports its own, never inline
```

```ts
// the server: one function, whatever the adapter turns it into
import { createHandler } from '@mote-js/core/server';
import { routes } from 'mote:routes/server';

const handle = createHandler({ routes, entry: '/src/index.ts', lang: 'ru', middleware: [session] });

export default handle;      // an adapter of your choice puts it in front of a socket
```

- A loader is handed one context object and reads from it what it needs: `params`, `query`, `url` and `path` of
  the request, its `method` and `headers`, the `request` itself, the `cookies` jar and the `route` the level came
  from (`LoadContext`).
- A loader answers with data or with a `Response` — returned or thrown, both end the request. An answer that is
  not a plain object or an array is `E_LOAD_RESULT` where it was made, so a page never renders over a string.
- Data is keyed by level id and reaches the document twice: as the level's props, which the markup is drawn
  from, and as a `#__data__` element beside `#__state__`. `router.start` reads that element, so hydration costs
  no request, and a page's rows never arrive in the layouts wrapping it.
- The payload uses the snapshot encoder, so `Date`, `Set`, `Map`, `RegExp` and `bigint` survive the trip and come
  back as the same kind; a function or a cycle of references is `E_SNAPSHOT_UNSUPPORTED`.
- Middleware runs in onion order: global first, then the route modules from the outermost level inward. Pass the
  request through by returning `next()`, by awaiting it, or by returning nothing — the chain runs the rest once
  either way, and a second `next()` is `E_MIDDLEWARE_NEXT`. A `Response` at any point ends it, which is how a
  redirect, a 401 and a 404 are written.
- Cookies are one jar per request, read the same way by middleware and by loaders. Whatever was written goes on
  every answer, a redirect included, and `Path`/`Max-Age`/`SameSite`/`HttpOnly`/`Secure` are what a `Set-Cookie`
  line carries. A name or a value the header cannot carry is refused at the write, where the author of the value
  can still see it (`E_COOKIE_INVALID`); `encodeURIComponent` is the writer's job, as it is on the wire.
- Only `mote:routes/server` names server files; the client's `mote:routes` carries no loader at all, and a direct
  `import './index.server.ts'` from client code stops in `resolveId` with `E_SERVER_MODULE_IN_CLIENT`. That is what
  makes the folder convention safe: a database import stays on the server because nothing on the client can
  reach it.
- `createHandler` takes `{ routes, table?, middleware?, entry?, head?, bodyBefore?, styles?, lang?, hydrate?, comments?,
  notFound?, onError? }` and compiles the table once, when it is created. A loader that throws is `onError`'s 500
  unless it threw a `Response`; a url the table has nothing for is `notFound`, or a plain 404.
- Two things a navigation does on the client: a level whose `params` moved starts without its old data — the id
  is one entry for every post — and a level that did not move keeps what the document carried. A level marked
  `server` does not wait for a document at all; it asks the url, which is the next bullet.
- The same url, with `?mote=data` on it, answers the navigation instead of the browser: the flag is taken off
  before the url means anything, so `ctx.url`, `ctx.path`, `ctx.query` and the match are what the page was written
  for, the loaders run in their usual order, and the answer is the map the document would have carried — same
  encoder, `application/json`, `no-store`. No markup is drawn, because nothing came for markup. A `redirect()`
  is still a redirect and a `notFound` still a 404, and the flag says nothing about the method: a
  `POST /admin/recipes?mote=data` answers with the data *after* the write, which is what a form wants.

## Scoped styles, and the CSS a document needs before it paints

Scoping is a build concern — it lives on the `@mote-js/core/vite` import, and the server half
(`renderStyleTags`, `RouteSheet`) is on the root import.

```css
/* src/pages/blog/index.css */
.card { padding: 1rem; }
.card .title { color: blue; }
:global(.dark) .card { background: #111; }
```

```html
<!-- src/pages/blog/index.html, as the build serves it -->
<article class="card" data-m-k3n2p1><h2 class="title" data-m-k3n2p1>Hello</h2></article>
```

- A module is a folder, so `index.html` and `index.css` are one component and one scope: the marker is a hash of
  their shared path, and the two transforms agree without asking each other. Nothing is imported out of a
  stylesheet, so a sheet costs nothing at run time — and markup you render by hand stays unscoped, on purpose.
- The marker goes onto every element the template creates and onto every compound of every selector, so
  `.card .title` reaches the component's own nodes and stops at a child component's. Document tags (`html`,
  `body`, `slot`, …) are left alone. PostCSS reads the sheet and `postcss-selector-parser` edits each selector,
  because quotes, brackets and `@media` have to survive the edit; a sheet that does not parse is `E_CSS_SYNTAX`
  with the file and position from the parser.
- Scoping is a property of the folder; globality is a property of the name. A stylesheet is scoped when a
  template of the same name sits beside it inside `styleDirs` (`src` by default, so the shell and every
  nested `layout.*` are scoped too). A sheet the author called `global.css` or `*.global.css` is global
  wherever it lies — the name outranks the folder — and a sheet with no template beside it is left alone, which
  is how a reset or a theme in `src/styles/reset.css` stays global without being declared (7.2). Globality is no
  longer read from a location: there is no `global/` folder and no sheet that escapes scoping by sitting outside
  the scan. `styles: false` turns scoping off for a project with a utility framework under it.
- `:global(...)` is the only escape hatch: the selector is unwrapped and nothing in that complex selector is
  scoped. `@keyframes` bodies keep their frame names, a marker never lands after `::before`, and running the
  transform twice writes no second marker. `:deep()` is not in the language yet.
- Critical CSS: a rendered chain answers with the sheets its levels own (`RenderRouteResult.sheets`, outermost
  layout first, one file once), and the virtual `mote:styles` module hands the server a collector that turns them
  into `<head>` markup — every `*.critical.css` of `src/` first, so the cascade reads global → layout → page.
  Naming a sheet `.critical.css` is the only way to ask for it: the project's reset and one component's own
  first paint are both spelled the same way, by a file the author can delete. `createHandler`
  takes `styles` as a string or as a function of those sheets. A sheet whose text the build cannot read stays a
  plain `<link>`: a missing file must not leave a page with no stylesheet at all.
- A lazy page's sheet is imported and awaited with its template and its logic, so a component is never mounted
  unstyled — that is what removes the FOUC, rather than a `media="print"` trick. `vite build` keeps the promise:
  the sheet becomes a hashed file of the page's own chunk, named in the manifest (8). `prefetch` is not in the
  language yet.

## The dev server, the build and the static export

`vite` is an optional peer (`>=5`) reached through a dynamic import, so importing the plugin —
which is how a linter and a unit test read a template — still needs no bundler installed; a machine without one
hears `E_VITE_NOT_INSTALLED`. There is no `mote` binary: a project's own scripts call these functions.

```ts
// dev.ts
import { createDevServer } from '@mote-js/core/vite';

console.info(await (await createDevServer()).listen());

// build.ts — `npm run build -- --ssg` is the second argument
import { buildApp } from '@mote-js/core/vite';

await buildApp({ ssg: process.argv.includes('--ssg') });
```

- Dev is one Vite server with `appType: 'custom'`: Vite answers for modules, assets and its own socket, and the
  middleware behind it renders everything else as a document. That document is written by the same `createHandler`
  a production server runs, reading `mote:routes/server` and `mote:styles` through `ssrLoadModule`, so dev has no
  private approximation of a project's loaders. A changed `index.server.ts` is re-read on the next request, because
  the table names it behind a getter; a page that appeared or disappeared is a new table, and a new table is the one
  thing in the stack that is rebuilt rather than re-read. Nothing binds a port until `listen()`, so a test hands
  `handle` a `Request` it built itself, and `onError` writes the stack into the page — a bare 500 is a production
  answer.
- HMR: the generated `mote:routes` module is the accept boundary. A page edit arrives as a new table, which
  `hotRoutes` hands to the router that is already showing the page; it rebuilds the chain and writes the old values
  back into it, so the reader of a page under construction has no reason to learn that anything happened. A change
  the graph cannot absorb (`mote:reload` — the page list moved) is a document reload, and a folder that is not a
  page is left to Vite's own rules.
- The build is two passes: the client one first, since it writes the manifest the second one reads. `buildConfigs()`
  returns exactly what each pass is told — the shape of it is a test, the real bundler runs in a harness — and a
  project's extra config appends plugins while its own keys win. `serverEntry: false` skips the second pass for a
  site that ships markup only.
- A production server is one function and a socket. `readManifest(dir)` answers the three questions a document
  asks (`entry`, `chunk(file)`, `text(url)`); `buildStyles(manifest)` turns a route's sheets into `<head>` markup
  the way 7.4 promised — the entry's sheet inlined, a route's sheet a hashed `<link>`; `serve()` puts the handler on
  `node:http`, and `createNodeHandler` is for a project that already has a server of its own. `serve({ assets })`
  puts the bundle folder in front of it: `assets: 'dist/client'` answers `/assets/index-4f2KdLpQ.js` off disk,
  `immutable` on a hashed name and `no-cache` on one that is not, and hands every url the folder does not hold —
  each `.html` included — to the handler, so a wrong path still meets the project's own `notFound`. Without it a
  built server renders markup the browser has no module to attach to, which is the difference between a page and a
  page that works. A missing manifest is no error for the reader — it returns an empty one — but the static export
  refuses to run without it, because a document that names `/src/index.ts` is a broken site that built successfully.
- SSG is that same handler answering a list of urls: `buildApp({ ssg: true })` writes `dist/public`. The list is the
  table's literal routes plus whatever a folder's `prerender` export names — `definePrerender` types it, and it may
  answer with urls (`/blog/a`), with the values of the parameters this level binds (`hello-world`, or
  `2026/renewables` for two), or with records (`{ params: { slug } }`) when a list of rows has no order to lean on.
  A pattern nothing can fill stays a server's route and is named in `result.skipped`; `missing: 'error'` makes that
  `E_PRERENDER_PARAM`. A redirect becomes a meta-refresh page, since a file carries no status; an answer that is not
  markup stops the build (`E_PRERENDER_STATUS`), and so do two urls that are one file (`E_PRERENDER_COLLISION`). The
  client bundle is copied beside the documents — one folder, one deploy — and the manifest is not, because a file
  host never asked about build names.
- The export builds its own handler, so it is given its own document options (`lang`, `head`, `hydrate`,
  `comments`, `middleware`): a server's answer and a build's file are two calls, and neither guesses the other's.
- One thing the file tree cannot say for itself: to a bundler a bare `.html` is a page of the site, so the generated
  table asks for a template as `…/index.html?mote-template`. The mark keeps `vite:build-html` from reading our
  generated descriptor as markup, and a dev server's own `?import` sits beside it happily.
- What the static export still cannot do on its own: a page whose data comes from a loader has no server to ask
  about a navigation, so its links load documents (the previous two sections say how the client decides that). The
  documents themselves are written with their data in them, which is the point of the export.

## Public API surface

| Import point | Contents | Plan step |
| --- | --- | --- |
| `.` — `@mote-js/core` | signals, `MoteError`, the renderer (`renderToString`, `mount`), the router (`createRouter`, `renderRoute`, `hotRoutes`, `navigate`, `mutate`), `renderStyleTags` | 2, 4, 5, 7, 8 (HMR boundary), 8.5 (navigation data, writes) |
| `./vite` — `@mote-js/core/vite` | Vite plugin: template parsing, type-checking of `{}`, scoped styles, `mote:routes`, `mote:routes/server`, `mote:styles`; `createDevServer`, `buildApp`, `buildConfigs`, `readManifest`, `buildStyles`, `prerenderApp` | 3, 5, 6, 7, 8 |
| `./server` — `@mote-js/core/server` | `defineLoader`, `defineMiddleware`, `createCookieJar`, `createHandler` (`RequestHandler`), `definePrerender`, `prerenderUrls`, `serve`, `createNodeHandler`, `createAssetReader` | 6, 8, 8.5 (`?mote=data`) |

`exports` follows the code: a subpath appears together with what it points at, so that the tarball never
advertises files that do not exist. The virtual module `mote:routes` is generated by the plugin; there is
no such package in the registry.

## Repository

The package lives in `packages/core` of the `mote-js/mote-js` monorepo (npm workspaces). Build:
`npm run build` at the root or inside the package folder. Tests: `npm test` (vitest, running
against `src/`, not `dist/`). `prepack` rebuilds `dist` before packing. Node >= 24. MIT licensed.

Template syntax is specified in `docs/template-syntax.md`; that file and the rest of the
documentation are written in Russian for now, an English version is planned.
