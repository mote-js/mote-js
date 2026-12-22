/**
 * The error code registry.
 *
 * What is promised to the outside is the code, not the text: `err.code` is stable and ends up in
 * log snapshots, the wording changes without touching the code style and allows translation. The
 * throw site passes data only — the text comes from here.
 *
 * Texts are English: the package is public, and a message reaches the user's console long before
 * any documentation is translated. Translation is a documentation layer, not a registry layer.
 *
 * Code names: `E_` + upper case, underscore separated. A new code is added here together with the
 * throw that uses it; in release notes a code is a string and is never renamed.
 *
 * Every entry carries its own one-line comment above the key and a section reference — codes are
 * sorted by name and a reader meets them one at a time, so a note about the family they belong to
 * lives here instead. A compiled template reports markup problems, a renderer reports the value an
 * author can go and look at, a router and a server report the path, the file or the export named in
 * the project, and the build names what to install or what to write.
 */
const ERROR_MESSAGES = {
  /** A button was written with no `type`, and a form reads the missing one as submit (2.11). */
  E_BUTTON_WITHOUT_TYPE: 'a <button> has no type: inside a form the missing one means submit (2.11)',
  /** An attribute name in camelCase: markup attributes are kebab-case; camelCase is for object keys (2.2). */
  E_CAMEL_CASE_ATTRIBUTE: 'an attribute is written in camelCase; markup attributes are kebab-case (2.2)',
  /** A cookie name or value is one a `Set-Cookie` header cannot carry (6). */
  E_COOKIE_INVALID: 'a cookie name or value is not one a Set-Cookie header can carry (6)',
  /** A component stylesheet that PostCSS cannot read; the position is in the file the author has open (7). */
  E_CSS_SYNTAX: 'a component stylesheet does not parse (7)',
  /** A computed reads itself, directly or along its dependency chain (2). */
  E_CYCLE_DETECTED: 'circular dependency: a computation reads itself through its dependency chain',
  /** A value was read from a scope that has already been disposed (2). */
  E_DISPOSED: 'access to a disposed scope',
  /** The same attribute name written twice on one tag (2.2). */
  E_DUPLICATE_ATTRIBUTE: 'the same attribute is written twice on one tag',
  /** An effect keeps writing to what it reads, so the update queue never settles (2). */
  E_EFFECT_LOOP: 'effect keeps writing to something it depends on: the update queue never settles',
  /** The project has no client entry module where the options say it should be (8). */
  E_ENTRY_MISSING: 'the project has no client entry module where the options say it should be (8)',
  /** An event attribute was written with no handler: a name, an expression, or inline JS (2.6). */
  E_EVENT_WITHOUT_VALUE: 'an event attribute has no handler (2.6)',
  /** An expression could not be turned into a function (3). */
  E_EXPRESSION_COMPILE: 'a template expression cannot be compiled to a function',
  /** Markup in the document does not match the template being attached to it (4). */
  E_HYDRATION_MISMATCH: 'the markup in the document does not match the template being bound',
  /** A framework invariant broke: this code is a bug report, not something an author did wrong (2). */
  E_INTERNAL: 'internal framework error',
  /** A directive the parser knows, used where its meaning does not exist (2.7). */
  E_INVALID_DIRECTIVE: 'a directive is used where its meaning does not exist',
  /** A `{` opened an expression that no `}` closes (2.1). */
  E_INVALID_INTERPOLATION: 'a {...} expression is not closed by a matching }',
  /** A layout in the matched chain has no outlet for the level below it (2.13). */
  E_LAYOUT_NO_OUTLET: 'a layout in the matched chain has no m-outlet element to render its page into (2.13)',
  /** A loader came back with something that is not props for the page (6). */
  E_LOAD_RESULT:
    'a loader answered with something that is not data: return an object of props, or throw a Response (6)',
  /** The server module of a route exports something the loader contract does not describe (6). */
  E_LOAD_SOURCE: 'a server module of a route is neither a loader nor an object with a `load` export (6)',
  /** An `m-for` element with no `m-key`: its rows cannot be updated in place (2.7). */
  E_LOOP_WITHOUT_KEY: 'an m-for element has no m-key: a list without a key is rebuilt instead of updated (2.7)',
  /** The client build wrote no manifest to read built asset names from (8). */
  E_MANIFEST_MISSING: 'there is no client build manifest to read built asset names from (8)',
  /** A middleware called `next()` for the second time in one request (6). */
  E_MIDDLEWARE_NEXT: 'a middleware called next() twice for one request (6)',
  /** A middleware came back with something that is not a Response (6). */
  E_MIDDLEWARE_RESULT:
    'a middleware returned something that is not a Response: return one, or nothing and let the chain answer (6)',
  /** The `middleware` a route exports is neither a function nor a list of them (6). */
  E_MIDDLEWARE_SOURCE: 'the `middleware` a route exports is not a function or a list of them (6)',
  /** An end tag names an element other than the one that is open (2.11). */
  E_MISMATCHED_END_TAG: 'an end tag closes a different element than the one that is open',
  /** `mount` was handed something that is not a node it can render into (4). */
  E_MOUNT_TARGET: 'mount needs an element, a shadow root or a document fragment',
  /** A form write did not reach the server, or the server refused it; nothing was recorded (6, 8.5). */
  E_MUTATE_FAILED: 'a form write did not reach the server, or the server refused it (6, 8.5)',
  /** `onCleanup` ran with no computation and no scope around it: there is nothing to attach to (2). */
  E_NO_OWNER: 'onCleanup was called outside a computation and outside a scope: there is nothing to attach cleanup to',
  /** Two prerendered urls name the same file on disk (8). */
  E_PRERENDER_COLLISION: 'two prerendered urls are the same file on disk (8)',
  /** A prerender item leaves a parameter of its route unbound (8). */
  E_PRERENDER_PARAM: 'a prerender item does not bind the parameters of the route it belongs to (8)',
  /** A prerender function came back with something other than a list of urls (8). */
  E_PRERENDER_RESULT: 'a prerender function answered with something other than a list of urls (8)',
  /** The `prerender` a route exports is not a function (8). */
  E_PRERENDER_SOURCE: 'the `prerender` a route exports is not a function (8)',
  /** A pre-rendered url answered with a status a file cannot hold (8). */
  E_PRERENDER_STATUS: 'a pre-rendered url answered with a status a file cannot hold (8)',
  /** A prerender url is one the route table does not match (8). */
  E_PRERENDER_URL: 'a prerender url is not one the route table matches (8)',
  /** Two entries claim the same path, so the table cannot say which one a url belongs to (4). */
  E_ROUTE_DUPLICATE: 'two route entries claim the same path (4)',
  /** Markup inside the pages folder that the convention routes to nothing: a page is `index.html` (4). */
  E_ROUTE_FILE_NAME: 'a .html under the pages folder is neither index.html nor layout.html, so nothing routes it (4)',
  /** No pattern in the table matches this url (5). */
  E_ROUTE_NOT_FOUND: 'no route in the table matches this url',
  /** Two levels of one matched chain write the same parameter name (4). */
  E_ROUTE_PARAM_CONFLICT: 'two segments of one matched chain write the same parameter name (4)',
  /** A route path is not a usable pattern (4). */
  E_ROUTE_PATH: 'a route path is not a usable pattern: it must start with / and hold [name] or :name segments',
  /** The site shell was written on an entry deeper than the pages root, where it would mean two shells (4). */
  E_ROUTE_SHELL: 'the site shell belongs to the "/" entry, because it wraps every url in the table (4)',
  /** A route entry names neither a page nor a layout to render (5). */
  E_ROUTE_SOURCE: 'a route entry has neither a page nor a layout to render',
  /** A navigation or a form write ran before `createRouter` gave the module a router (5). */
  E_ROUTER_NOT_STARTED: 'this navigation needs a router: createRouter has to run first',
  /** A `<div />`: markup is HTML, and a container is closed by an end tag (2.11). */
  E_SELF_CLOSING_CONTAINER: 'a container tag cannot be self-closed; write an explicit end tag (2.11)',
  /** The build was pointed at a server entry that is not there to bundle (8). */
  E_SERVER_ENTRY_MISSING: 'the project has no server entry module for the build to bundle (8)',
  /** A `*.server.ts` module reached client code, which is what the route table exists to prevent (6). */
  E_SERVER_MODULE_IN_CLIENT:
    'a `*.server.ts` module was imported from client code: only the route table reaches it (6)',
  /** A state value has no form the snapshot can carry, so the client cannot resume it (4). */
  E_SNAPSHOT_UNSUPPORTED: 'a state value cannot be put into the state snapshot',
  /** An end tag has no open element to close (2.11). */
  E_STRAY_END_TAG: 'an end tag has no matching start tag',
  /** A component reached the renderer with no template of its own (3, 4). */
  E_TEMPLATE_MISSING: 'a component was rendered without a template',
  /** A template expression does not type-check against the scope of its module (3). */
  E_TEMPLATE_TYPE_ERROR: 'a template expression does not type-check against the component',
  /** An element was opened and the file ended inside it (2.11). */
  E_UNCLOSED_ELEMENT: 'an element was opened and never closed',
  /** An attribute that is in neither `DOM_ATTRIBUTES` nor the props of the component (2.2). */
  E_UNKNOWN_ATTRIBUTE: 'an attribute is neither a known DOM attribute nor a declared prop (2.2)',
  /** An `m-` prefixed attribute that belongs to no directive the compiler knows (2.7). */
  E_UNKNOWN_DIRECTIVE: 'an m- attribute is not one of the directives the compiler knows (2.11)',
  /** A tag that is neither a native element nor a kebab-case name, so nothing can say what it is (2.11). */
  E_UNKNOWN_TAG: 'a tag is neither a native element nor a kebab-case custom element name (2.11)',
  /** vite is absent, and both the dev server and the build are built on it (8). */
  E_VITE_NOT_INSTALLED: 'vite is not installed: the dev server and the build need it (8)',
} as const;

/** An error code from the registry. */
export type MoteErrorCode = keyof typeof ERROR_MESSAGES;

/** "Is this one of our codes" without importing the class: strings arrive from logs and from serialization. */
export function isMoteErrorCode(value: unknown): value is MoteErrorCode {
  return typeof value === 'string' && Object.hasOwn(ERROR_MESSAGES, value);
}

export { ERROR_MESSAGES };
