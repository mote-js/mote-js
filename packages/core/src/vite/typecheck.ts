/**
 * Type-checking the expressions of a template.
 *
 * A `.html` file is not something TypeScript understands, so the checker is fed a generated `.ts` file
 * next to it: the scope comes from the default export of the module's logic file, the control flow of
 * the template is mirrored as real `if`/`else if`/`for` statements, and every `{}` appears verbatim as
 * an expression. Mirroring is what makes the result usable — `m-if="user"` followed by `{user.name}`
 * narrows `user` the way TypeScript narrows it in an `if`, so a nullable field does not light up on
 * every read, and `m-for="item of items"` gives `item` the element type of the collection.
 *
 * Only diagnostics that land inside an expression are kept: the generated file exists to host the
 * author's code, and anything TypeScript says about our own scaffolding is not the author's problem.
 * Kept positions are mapped back by arithmetic, not by a source map — the emitted text is the written
 * text, at an offset we know exactly.
 *
 * One `ts.LanguageService` is shared for the whole process (step 3 pitfalls: it is heavy). Virtual
 * files live in the template's own folder rather than under a `\0` prefix, because module resolution
 * walks up from the file's directory to find `node_modules`.
 */

import path from 'node:path';
import ts from 'typescript';

import { parseSignalPath } from '../template/extract.js';
import { isKnownDomAttribute } from '../template/html-data.js';
import { collectExpressions, formatDiagnostic, readDirectiveExpression } from '../template/parse.js';
import { COMPONENT_ALIAS, isDeclarableName, SCOPE_ALIAS, SCOPE_PRELUDE } from './template-scope.js';

import type {
  ExpressionRole,
  ParsedTemplate,
  TemplateAttribute,
  TemplateDiagnostic,
  TemplateElement,
  TemplateNode,
} from '../template/parse.js';

/** The shape of one expression as it was emitted, for mapping positions back. */
type EmittedExpression = {
  /** Length of the text as written. */
  htmlLength: number;
  /** Offset of the first written character in the template. */
  htmlStart: number;
  role: ExpressionRole;
  /** Length of the emitted text, which can exceed what was written. */
  vLength: number;
  /** Offset of the expression text inside the generated file. */
  vStart: number;
  /**
   * Statement form only: offset past the closing `);`. A syntax error about a missing operand is
   * reported there rather than inside the text, and it still belongs to the template.
   */
  wrapEnd?: number;
};

type ExpressionLike = {
  readonly contentStart?: number | undefined;
  readonly start: number;
  readonly text: string;
};

type Generation = {
  spans: EmittedExpression[];
  text: string;
};

type Project = {
  compilerOptions: ts.CompilerOptions;
  fileNames: string[];
};

type Store = {
  cwd: string;
  options: ts.CompilerOptions;
  /** Enumerated scope members per probe file, stamped by the version of their source. */
  probeCache: Map<string, null | string[]>;
  /** Root file names of the program: project files plus everything generated. */
  roots: string[];
  service: ts.LanguageService;
  versions: Map<string, number>;
  virtual: Map<string, string>;
};

export type TypecheckOptions = {
  /** Component tag to module path, for checking attribute names against props (1.8). */
  components?: Readonly<Record<string, string>> | undefined;
  /** Working directory of the language service. */
  cwd?: string;
  /** Absolute path of the template, as Vite knows it. */
  file: string;
  /** Absolute path of the logic file; the sibling of `file` when omitted. */
  logicFile?: string;
  /** tsconfig to read compiler options from; searched upward when omitted. */
  project?: string;
};

export type TypecheckResult = {
  diagnostics: TemplateDiagnostic[];
  /** Why no expression was checked. */
  skipped: null | TypecheckSkip;
  /** Generated source, kept so a caller can write it out for debugging. */
  source: null | string;
  /** Path of the generated file, `null` when nothing was generated. */
  virtualFile: null | string;
};

export type TypecheckSkip =
  | 'no-expressions'
  | 'no-logic-file'
  /**
   * The installed TypeScript has no `createLanguageService` — the 7.x line is project-path based, and
   * a template cannot be checked through it. Structural diagnostics still apply.
   */
  | 'unsupported-typescript';

/** Attributes that are never props and never a mistake on a component (2.8, 2.9). */
const ALWAYS_ALLOWED = ['class', 'style', 'id', 'is', 'key', 'ref'];

const GENERATED_HEADER = '// Generated from a .html template by @mote-js/core/vite — do not edit, do not import.';

/** Suffixes a template's logic module can carry, in the order 1.1 puts them together. */
const LOGIC_SUFFIXES = ['.client.ts', '.client.tsx', '.client.js', '.client.mjs'];

/** "Cannot find name" and its suggestion twin, meaningless when the scope is unknown. */
const UNRESOLVED_NAME = new Set([2304, 2552]);

let store: null | Store = null;

let storeKey = '';

function bumpVersion(active: Store, fileName: string): void {
  active.versions.set(fileName, (active.versions.get(fileName) ?? 0) + 1);
}

function camelCase(name: string): string {
  return name.replaceAll(/-+([a-z0-9])/g, (_match, char: string) => char.toUpperCase());
}

// --- generation -----------------------------------------------------------------------------------

/**
 * The members of one `m-if` chain, and the index the walk stopped at (2.7).
 *
 * Whitespace and comments sit between branches without breaking the chain, and carry nothing to check, so
 * the walk simply steps over them; anything else ends it.
 */
function chainOf(nodes: readonly TemplateNode[], from: number): { members: TemplateElement[]; next: number } {
  const members: TemplateElement[] = [];
  let i = from;
  while (i < nodes.length) {
    const node = nodes[i];
    if (!node) {
      break;
    }
    if (node.kind === 'element') {
      const shouldChain =
        members.length === 0 ? Boolean(node.directives.if) : Boolean(node.directives.elseIf || node.directives.else);
      if (!shouldChain) {
        break;
      }
      members.push(node);
      i += 1;
      continue;
    }
    if (members.length === 0) {
      break;
    }
    if (node.kind === 'comment' || (node.kind === 'text' && node.raw.trim() === '')) {
      i += 1;
      continue;
    }
    break;
  }
  return { members, next: i };
}

// --- component props ------------------------------------------------------------------------------

/**
 * Attribute names on component tags, checked against the props of that component.
 *
 * 2.9 resolves an attribute in this order: prop first, then a DOM attribute on the wrapper. A name
 * outside both is a typo, and only the checker can tell, because props live in the other module. A
 * component whose props cannot be enumerated is left alone — the same rule as for the template scope.
 */
function checkComponentAttributes(
  active: Store,
  parsed: ParsedTemplate,
  components: Readonly<Record<string, string>>,
  htmlFile: string,
): TemplateDiagnostic[] {
  const out: TemplateDiagnostic[] = [];
  const cache = new Map<string, null | string[]>();

  const readProps = (modulePath: string): null | string[] => {
    const hit = cache.get(modulePath);
    if (hit !== undefined) {
      return hit;
    }
    const probe = `${modulePath}.mote-props.ts`;
    const text = [
      GENERATED_HEADER,
      `import ${COMPONENT_ALIAS} from '${importSpecifier(htmlFile, modulePath)}';`,
      SCOPE_PRELUDE,
      `declare const __props: __PropsOf<typeof ${COMPONENT_ALIAS}>;`,
    ].join('\n');
    writeVirtual(active, probe, text);
    const names = readProperties(active, probe, '__props');
    cache.set(modulePath, names);
    return names;
  };

  const visit = (nodes: readonly TemplateNode[]): void => {
    for (const node of nodes) {
      if (node.kind !== 'element') {
        continue;
      }
      if (node.isComponent) {
        checkElement(node);
      }
      visit(node.children);
    }
  };

  const checkElement = (el: TemplateElement): void => {
    const modulePath = components[el.lowerTag];
    if (!modulePath) {
      return;
    }
    const props = readProps(toPath(modulePath));
    if (!props) {
      return;
    }
    const declared = new Set<string>(props);
    const declaredLower = new Set<string>(props.map((name) => name.toLowerCase()));
    for (const attr of el.attributes) {
      if (attr.isDirective || ALWAYS_ALLOWED.includes(attr.lowerName)) {
        continue;
      }
      if (/^on[a-z]/.test(attr.lowerName)) {
        continue;
      }
      if (isKnownDomAttribute(attr.name)) {
        continue;
      }
      // Markup attributes are kebab-case (the parser rejects camelCase); matching normalises the
      // written kebab name to the camelCase prop key it declares (2.2, 2.5).
      const candidates = [attr.name, attr.lowerName, camelCase(attr.name), camelCase(attr.lowerName)];
      if (candidates.some((name) => declared.has(name) || declaredLower.has(name.toLowerCase()))) {
        continue;
      }
      out.push({
        code: 'E_UNKNOWN_ATTRIBUTE',
        detail: `"${attr.name}" is not a prop of <${el.tag}> and not a DOM attribute (2.2)`,
        end: attr.end,
        file: parsed.file,
        message: formatDiagnostic(
          'E_UNKNOWN_ATTRIBUTE',
          `"${attr.name}" is not a prop of <${el.tag}> and not a DOM attribute`,
        ),
        source: 'mote',
        start: attr.start,
      });
    }
  };

  visit(parsed.nodes);
  return out;
}

// --- diagnostics ----------------------------------------------------------------------------------

/**
 * TypeScript diagnostics of the generated file, brought back to the template.
 *
 * @param scopeNames `null` in permissive mode, where an unresolved name is not evidence of a mistake
 */
function collectDiagnostics(
  active: Store,
  virtualFile: string,
  parsed: ParsedTemplate,
  generation: Generation,
  scopeNames: null | readonly string[],
): TemplateDiagnostic[] {
  const reported = [
    ...active.service.getSyntacticDiagnostics(virtualFile),
    ...active.service.getSemanticDiagnostics(virtualFile),
  ];
  const out: TemplateDiagnostic[] = [];
  for (const diagnostic of reported) {
    if (diagnostic.file && toPath(diagnostic.file.fileName) !== virtualFile) {
      continue;
    }
    if (!scopeNames && UNRESOLVED_NAME.has(diagnostic.code)) {
      continue;
    }
    if (diagnostic.start === undefined || diagnostic.length === undefined) {
      continue;
    }
    const located = locate(generation.spans, diagnostic.start, diagnostic.length);
    if (!located) {
      continue;
    }
    const detail = [
      `${ts.flattenDiagnosticMessageText(diagnostic.messageText, ' ')} (TS${diagnostic.code})`,
      located.role,
      `in ${path.basename(parsed.file)}`,
    ].join(' ');
    out.push({
      code: 'E_TEMPLATE_TYPE_ERROR',
      detail,
      end: located.end,
      file: parsed.file,
      message: formatDiagnostic('E_TEMPLATE_TYPE_ERROR', detail),
      source: 'typescript',
      start: located.start,
      tsCode: diagnostic.code,
    });
  }
  return out;
}

function defaultOptions(): ts.CompilerOptions {
  return {
    lib: ['lib.es2022.d.ts', 'lib.dom.d.ts', 'lib.dom.iterable.d.ts'],
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    noUncheckedIndexedAccess: true,
    skipLibCheck: true,
    strict: true,
    target: ts.ScriptTarget.ES2022,
  };
}

/** Release the shared service. A later call to `typecheckTemplate` starts a fresh one. */
export function disposeTypecheck(): void {
  if (!store) {
    return;
  }
  store.service.dispose();
  store = null;
  storeKey = '';
}

// --- language service -----------------------------------------------------------------------------

function ensureStore(options: TypecheckOptions, htmlFile: string): Store {
  const cwd = toPath(options.cwd ?? path.dirname(htmlFile));
  const key = `${cwd}|${options.project ?? ''}`;
  if (store && storeKey === key) {
    return store;
  }
  // A different root means a different service, and the old one still holds a program and its watchers.
  store?.service.dispose();

  const { compilerOptions, fileNames } = readProject(cwd, options.project);
  const virtual = new Map<string, string>();
  const versions = new Map<string, number>();
  const roots = [...fileNames];

  const host: ts.LanguageServiceHost = {
    directoryExists: (directory) => ts.sys.directoryExists(directory),
    fileExists: (fileName) => virtual.has(fileName) || ts.sys.fileExists(fileName),
    getCompilationSettings: () => compilerOptions,
    getCurrentDirectory: () => cwd,
    getDefaultLibFileName: (settings) => ts.getDefaultLibFilePath(settings),
    getDirectories: (directory) => ts.sys.getDirectories(directory),
    getScriptFileNames: () => roots,
    getScriptSnapshot: (fileName) => toScriptSnapshot(virtual, fileName),
    getScriptVersion: (fileName) => readVersion(virtual, versions, fileName),
    // Called through an arrow like its neighbours: handed over bare, the method would lose the `ts.sys` it reads
    // its file system off.
    readDirectory: (rootDir, extensions, excludes, includes, depth) =>
      ts.sys.readDirectory(rootDir, extensions, excludes, includes, depth),
    readFile: (fileName) => virtual.get(fileName) ?? ts.sys.readFile(fileName),
    useCaseSensitiveFileNames: () => ts.sys.useCaseSensitiveFileNames,
  };

  store = {
    cwd,
    options: compilerOptions,
    probeCache: new Map(),
    roots,
    service: ts.createLanguageService(host, ts.createDocumentRegistry()),
    versions,
    virtual,
  };
  storeKey = key;
  return store;
}

// --- scope enumeration ----------------------------------------------------------------------------

/**
 * Names the template can use, read from the type checker.
 *
 * `null` means "unknown scope" — the default export is `any`, has no members, or the probe could not be
 * resolved. Callers then keep the expressions checked but stop treating an unresolved name as an error,
 * because there is nothing to have resolved it against.
 */
function enumerateScope(active: Store, htmlFile: string, logicFile: string): null | string[] {
  const stamp = `${logicFile}|${readVersion(active.virtual, active.versions, logicFile)}`;
  const cached = active.probeCache.get(stamp);
  if (cached !== undefined) {
    return cached;
  }

  const probe = `${htmlFile}.mote-scope.ts`;
  const text = [
    GENERATED_HEADER,
    `import ${COMPONENT_ALIAS} from '${importSpecifier(htmlFile, logicFile)}';`,
    SCOPE_PRELUDE,
    `declare const __probe: __ScopeOf<typeof ${COMPONENT_ALIAS}>;`,
  ].join('\n');
  writeVirtual(active, probe, text);

  const names = readProperties(active, probe, '__probe');
  active.probeCache.set(stamp, names);
  return names;
}

/**
 * Build the `.ts` file a template is checked as.
 *
 * @param scopeNames members of the scope; `null` when the scope could not be enumerated
 */
function generate(parsed: ParsedTemplate, specifier: string, scopeNames: null | readonly string[]): Generation {
  const chunks: string[] = [];
  const spans: EmittedExpression[] = [];
  let length = 0;
  let statements = 0;

  const emit = (text: string): void => {
    chunks.push(text);
    length += text.length;
  };

  /** Write the expression verbatim and remember where it went. */
  const emitExpr = (expr: ExpressionLike, role: ExpressionRole): EmittedExpression | null => {
    if (!expr.text) {
      emit('undefined');
      return null;
    }
    const vStart = length;
    emit(expr.text);
    const span: EmittedExpression = {
      htmlLength: expr.text.length,
      htmlStart: expr.contentStart ?? expr.start,
      role,
      vLength: expr.text.length,
      vStart,
    };
    spans.push(span);
    return span;
  };

  /** An expression as a statement of its own, on lines that cannot be broken by a `//` comment. */
  const emitStatement = (expr: ExpressionLike, role: ExpressionRole): void => {
    statements += 1;
    emit(`const __e${statements} = (\n`);
    const span = emitExpr(expr, role);
    emit('\n);\n');
    if (span) {
      span.wrapEnd = length;
    }
  };

  const emitAttributes = (el: TemplateElement): void => {
    for (const attr of el.attributes) {
      if (attr.isDirective) {
        continue;
      }
      if (/^on[a-z]/.test(attr.lowerName)) {
        const expr = attr.expression;
        // A bare name is a lookup in the scope (2.6); any other literal is HTML inline JS, not ours.
        if (expr) {
          emitStatement(expr, 'event');
        } else if (attr.hasValue && parseSignalPath(attr.raw)) {
          emitStatement(readDirectiveExpression(attr), 'event');
        }
        continue;
      }
      for (const part of attr.parts) {
        if (part.kind === 'expression') {
          emitStatement(part, 'attribute');
        }
      }
    }
  };

  const emitElement = (el: TemplateElement): void => {
    const forOf = el.directives.for;
    if (forOf) {
      emit(`for (const [${forOf.item.name}${forOf.index ? `, ${forOf.index.name}` : ''}] of __iter(\n`);
      emitExpr(forOf.source, 'm-for-source');
      emit('\n)) {\n');
    }
    emitAttributes(el);
    const { key } = el.directives;
    if (key) {
      emitStatement(readDirectiveExpression(key), 'm-key');
    }
    const { bind } = el.directives;
    if (bind) {
      emitStatement(readDirectiveExpression(bind), 'm-bind');
    }
    emitNodes(el.children);
    if (forOf) {
      emit('}\n');
    }
  };

  /**
   * One `m-if`/`m-else-if`/`m-else` chain as a single statement.
   *
   * The brace that opens the next branch closes the previous one, which is what keeps the branches in
   * the same statement and TypeScript's narrowing alive from `m-if` down to the last `m-else`.
   */
  const emitChain = (nodes: readonly TemplateNode[], from: number): number => {
    const chain = chainOf(nodes, from);
    for (const [index, member] of chain.members.entries()) {
      const condition = member.directives.if ?? member.directives.elseIf;
      if (index === 0) {
        emit('if (\n');
      } else if (condition) {
        emit('} else if (\n');
      } else {
        emit('} else {\n');
      }
      if (condition) {
        emitExpr(readDirectiveExpression(condition), member.directives.if ? 'm-if' : 'm-else-if');
        emit('\n) {\n');
      }
      emitElement(member);
    }
    emit('}\n');
    return chain.next;
  };

  /** An `m-if`-less branch tail, left over from a chain whose head is missing (already a parse error). */
  const emitGuarded = (condition: null | TemplateAttribute, role: ExpressionRole, body: () => void): void => {
    if (!condition) {
      emit('{\n');
      body();
      emit('}\n');
      return;
    }
    emit('if (\n');
    emitExpr(readDirectiveExpression(condition), role);
    emit('\n) {\n');
    body();
    emit('}\n');
  };

  const emitNodes = (nodes: readonly TemplateNode[]): void => {
    for (let i = 0; i < nodes.length; i += 1) {
      const node = nodes[i];
      if (!node) {
        continue;
      }
      if (node.kind === 'text') {
        if (!node.interpolated) {
          continue;
        }
        for (const part of node.parts) {
          if (part.kind === 'expression') {
            emitStatement(part, 'text');
          }
        }
        continue;
      }
      if (node.kind !== 'element') {
        continue;
      }
      if (node.directives.if) {
        i = emitChain(nodes, i) - 1;
        continue;
      }
      if (node.directives.elseIf) {
        emitGuarded(node.directives.elseIf, 'm-else-if', () => {
          emitElement(node);
        });
        continue;
      }
      emitElement(node);
    }
  };

  const header = [
    GENERATED_HEADER,
    `import ${COMPONENT_ALIAS} from '${specifier}';`,
    SCOPE_PRELUDE,
    `type ${SCOPE_ALIAS} = __ScopeOf<typeof ${COMPONENT_ALIAS}>;`,
  ];
  if (scopeNames) {
    for (const name of scopeNames) {
      header.push(`declare const ${name}: ${SCOPE_ALIAS}[${JSON.stringify(name)}];`);
    }
  }
  emit(`${header.join('\n')}\n\n`);
  emitNodes(parsed.nodes);

  return { spans, text: chunks.join('') };
}

/** Import specifier from a file in the template's folder to a module elsewhere. */
function importSpecifier(fromFile: string, toFile: string): string {
  const relative = path.relative(path.dirname(fromFile), toFile).replaceAll('\\', '/');
  const withoutExtension = relative.replace(/\.(?:jsx?|mjs|cjs|tsx?|mts|cts)$/, '');
  if (withoutExtension === '') {
    return '.';
  }
  return withoutExtension.startsWith('.') || withoutExtension.startsWith('..')
    ? withoutExtension
    : `./${withoutExtension}`;
}

/**
 * Drop cached state.
 *
 * Without a path, everything generated is forgotten — what a dev server does on a full restart. With
 * one, only the artifacts derived from that file go, which is what a change to a logic file needs:
 * the template scope is enumerated from it.
 */
export function invalidateTypecheck(file?: string): void {
  if (!store) {
    return;
  }
  if (!file) {
    store.virtual.clear();
    store.versions.clear();
    store.probeCache.clear();
    return;
  }
  const target = toPath(file);
  const active = store;
  active.probeCache.forEach((_names, key) => {
    if (key.startsWith(`${target}|`)) {
      active.probeCache.delete(key);
    }
  });
  for (const suffix of ['.mote.ts', '.mote-scope.ts']) {
    const derived = target.endsWith(suffix) ? target : `${target}${suffix}`;
    if (active.virtual.has(derived)) {
      active.virtual.delete(derived);
      bumpVersion(active, derived);
    }
  }
  bumpVersion(active, target);
}

/**
 * The template range a generated-file range falls into, `null` when it is scaffolding.
 *
 * A position on the wrapper of a statement (`total +` missing its operand, reported at the closing
 * paren) is still about the author's text, so it maps to the tail of the expression instead of
 * disappearing.
 */
function locate(
  spans: readonly EmittedExpression[],
  start: number,
  length: number,
): null | { end: number; role: ExpressionRole; start: number } {
  const vEnd = start + Math.max(0, length);
  let best: EmittedExpression | null = null;
  for (const span of spans) {
    const spanEnd = span.vStart + span.vLength;
    if (start >= span.vStart && vEnd <= spanEnd) {
      best = span;
      break;
    }
    if (!best && start < spanEnd && vEnd > span.vStart) {
      best = span;
    }
  }
  if (!best) {
    best = spans.find((span) => span.wrapEnd !== undefined && start >= span.vStart && start <= span.wrapEnd) ?? null;
    if (!best) {
      return null;
    }
    const tail = best.htmlStart + best.htmlLength;
    return { end: tail, role: best.role, start: Math.max(best.htmlStart, tail - 1) };
  }
  const span = best;
  const offset = (at: number): number => {
    const local = Math.max(0, at - span.vStart);
    return span.htmlStart + Math.min(local, span.htmlLength);
  };
  const mappedStart = offset(start);
  const mappedEnd = offset(vEnd);
  return {
    end: mappedEnd > mappedStart ? mappedEnd : Math.min(mappedStart + 1, span.htmlStart + span.htmlLength),
    role: span.role,
    start: mappedStart,
  };
}

/** Modified time of a file on disk; `ts.sys` answers with a string, a date, or nothing at all. */
function mtime(fileName: string): null | number {
  if (!ts.sys.fileExists(fileName)) {
    return null;
  }
  const stamp = ts.sys.getModifiedTime?.(fileName);
  if (stamp === undefined) {
    return null;
  }
  if (stamp instanceof Date) {
    return stamp.getTime();
  }
  const numeric = Number(stamp);
  if (Number.isFinite(numeric)) {
    return numeric;
  }
  const asDate = Date.parse(stamp);
  return Number.isFinite(asDate) ? asDate : null;
}

/**
 * Compiler options of the application the template belongs to.
 *
 * `noUnusedLocals`/`noUnusedParameters` are cleared: the generated file declares names the template may
 * never read, and that is not the author's mistake. `skipLibCheck` stays on — the checked program is
 * ours, and a library's own errors are not template errors.
 */
function readProject(cwd: string, project?: string): Project {
  const configPath = project ?? ts.findConfigFile(cwd, (file) => ts.sys.fileExists(file), 'tsconfig.json');
  if (!configPath) {
    return { compilerOptions: defaultOptions(), fileNames: [] };
  }
  const parsedConfig = ts.getParsedCommandLineOfConfigFile(path.resolve(cwd, configPath), undefined, {
    ...ts.sys,
    onUnRecoverableConfigFileDiagnostic() {
      // Swallowed on purpose: a config that cannot be read answers `undefined` below, and the template is
      // checked against the defaults rather than stopping the build over a file the plugin never asked for.
    },
  });
  if (!parsedConfig) {
    return { compilerOptions: defaultOptions(), fileNames: [] };
  }
  return {
    compilerOptions: {
      ...parsedConfig.options,
      noEmit: false,
      noUnusedLocals: false,
      noUnusedParameters: false,
      skipLibCheck: true,
    },
    fileNames: parsedConfig.fileNames,
  };
}

/** Property names of the type a `declare const` in a generated file resolves to. */
function readProperties(active: Store, fileName: string, declaration: string): null | string[] {
  const program = active.service.getProgram();
  if (!program) {
    return null;
  }
  const sourceFile = program.getSourceFile(fileName);
  if (!sourceFile) {
    return null;
  }

  const found: ts.Identifier[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === declaration) {
      found.push(node.name);
      return;
    }
    node.forEachChild(visit);
  };
  sourceFile.forEachChild(visit);

  const target = found[0];
  if (!target) {
    return null;
  }
  const checker = program.getTypeChecker();
  const type = checker.getTypeAtLocation(target);
  if ((type.flags & ts.TypeFlags.Any) !== 0) {
    return null;
  }

  const names: string[] = [];
  const seen = new Set<string>();
  for (const symbol of checker.getPropertiesOfType(type)) {
    const name = symbol.getName();
    if (!isDeclarableName(name) || seen.has(name)) {
      continue;
    }
    seen.add(name);
    names.push(name);
  }
  return names.length > 0 ? names : null;
}

function readVersion(virtual: Map<string, string>, versions: Map<string, number>, fileName: string): string {
  if (virtual.has(fileName)) {
    return String(versions.get(fileName) ?? 0);
  }
  return String(mtime(fileName) ?? -1);
}

// --- paths ----------------------------------------------------------------------------------------

/**
 * The module that owns a template's scope: the sibling of the same name (1.1, 4).
 *
 * `index.html` takes `index.client.ts` and `layout.html` takes `layout.client.ts`, which is the pairing the
 * route table builds its entries from — checking a folder's markup against some other module of the same
 * folder would report mistakes about names the template was never run with. A template without its own
 * logic file has no declared scope, and guessing from other files would report names the convention has
 * never promised.
 */
export function resolveLogicFile(htmlFile: string): null | string {
  if (!htmlFile.endsWith('.html')) {
    return null;
  }
  const stem = htmlFile.slice(0, -'.html'.length);
  for (const suffix of LOGIC_SUFFIXES) {
    const full = `${stem}${suffix}`;
    if (ts.sys.fileExists(full)) {
      return toPath(full);
    }
  }
  return null;
}

function toFilePath(url: string): string {
  const withoutScheme = url.slice('file://'.length).replace(/^\/([a-zA-Z]:)/, '$1');
  return path.resolve(decodeURIComponent(withoutScheme.replace(/\?#?$/, '')));
}

/** `file://` URLs and Windows separators turned into what TypeScript uses as a file name. */
function toPath(file: string): string {
  const absolute = file.startsWith('file://') ? toFilePath(file) : path.resolve(file);
  return absolute.replaceAll('\\', '/');
}

function toScriptSnapshot(virtual: Map<string, string>, fileName: string): ts.IScriptSnapshot | undefined {
  const generated = virtual.get(fileName);
  if (generated !== undefined) {
    return ts.ScriptSnapshot.fromString(generated);
  }
  if (!ts.sys.fileExists(fileName)) {
    return undefined;
  }
  const text = ts.sys.readFile(fileName);
  return text === undefined ? undefined : ts.ScriptSnapshot.fromString(text);
}

/** Path of the file a template is checked as. */
export function toVirtualPath(htmlFile: string): string {
  return `${htmlFile}.mote.ts`;
}

/**
 * Check every expression of a parsed template against the component's types.
 *
 * Structural diagnostics are the caller's (`parseTemplate`), this returns only the ones that needed a
 * type checker: TypeScript errors positioned back in the template, plus attribute names that are
 * neither props of the component nor DOM attributes (2.2).
 */
export function typecheckTemplate(parsed: ParsedTemplate, options: TypecheckOptions): TypecheckResult {
  if (typeof ts.createLanguageService !== 'function') {
    return { diagnostics: [], skipped: 'unsupported-typescript', source: null, virtualFile: null };
  }
  const htmlFile = toPath(options.file);
  const active = ensureStore(options, htmlFile);

  const propIssues = options.components ? checkComponentAttributes(active, parsed, options.components, htmlFile) : [];

  const expressions = collectExpressions(parsed.nodes);
  if (expressions.length === 0) {
    return { diagnostics: propIssues, skipped: 'no-expressions', source: null, virtualFile: null };
  }

  const logicFile = options.logicFile ? toPath(options.logicFile) : resolveLogicFile(htmlFile);
  if (!logicFile) {
    return { diagnostics: propIssues, skipped: 'no-logic-file', source: null, virtualFile: null };
  }

  const scopeNames = enumerateScope(active, htmlFile, logicFile);
  const generation = generate(parsed, importSpecifier(htmlFile, logicFile), scopeNames);
  const virtualFile = toVirtualPath(htmlFile);
  writeVirtual(active, virtualFile, generation.text);

  const diagnostics = [...propIssues, ...collectDiagnostics(active, virtualFile, parsed, generation, scopeNames)];
  return { diagnostics, skipped: null, source: generation.text, virtualFile };
}

function writeVirtual(active: Store, fileName: string, text: string): void {
  if (active.virtual.get(fileName) === text) {
    return;
  }
  active.virtual.set(fileName, text);
  bumpVersion(active, fileName);
  if (!active.roots.includes(fileName)) {
    active.roots.push(fileName);
  }
}
