import { spacingMeta as enMessages } from '../lint-messages/en.js';
import { getMessages, resolveLocale } from '../lint-messages/get-messages.js';
import { SORT_CORE_NAME, SORT_CORE_VERSION } from '../version.js';

import type { TSESTree } from '@typescript-eslint/utils';
import type { Rule, SourceCode } from 'eslint';
import type {
  ClassifyInfo,
  ClassifyKind,
  GroupTop,
  ImportSources,
  ResolvedModuleOrder,
  ScriptOrderEntry,
  ScriptOrderModeDef,
  ScriptOrderRuleContext,
  SortRuleOptions,
} from './script-order-types.js';

/**
 * A comment cut down to the four numbers the block builder reads. `SourceCode.getAllComments()`
 * answers in the estree world, where `range`/`loc` are optional and the `Comment` union does not
 * meet `TSESTree` — normalising once avoids arguing with both.
 */
type CommentFragment = {
  end: number;
  start: number;
  startLine: number;
};

/** One top-level statement with the comments that travel with it; `entry` is null for an import. */
type OrderBlock = {
  end: number;
  entry: null | ScriptOrderEntry;
  start: number;
  stmt: TSESTree.Node;
};

/** Message ids of the ordering rules, read off the bundle that carries them. */
type OrderMessageKey = keyof typeof ORDER_MESSAGES;

type OrderReportDescriptor = {
  data: Record<string, string>;
  fix?: null | Rule.ReportFixer;
  loc?: { column: number; endLine?: number; line: number };
  messageId: OrderMessageKey;
  node: TSESTree.Node;
};

/**
 * Reports of one scope. The first violation of a sortable body carries the whole-body fix, so one
 * `--fix` pass moves every declaration at once instead of letting per-entry fixes fight over ranges.
 */
type OrderReporter = {
  context: ScriptOrderRuleContext;
  fix: null | Rule.ReportFixer;
};

/** Text used when a violating declaration carries no readable name. */
const FALLBACK_NAME = 'declaration';

const NO_SKIP = new Set<number>();

/**
 * Default report texts: the English bundle is reused as `meta.messages`, so a
 * message id is never written down twice.
 */
const ORDER_MESSAGES = enMessages;

/** Kept as a literal type so the inferred rule object still satisfies `ESLint.Plugin`. */
const ORDER_TYPE = 'layout' as const;

/**
 * Option keys every rule driven by the engine reads, as a JSON-schema property map. A framework
 * rule layered on top of the engine spreads it and adds its own key, so the shared list lives in
 * one place. `moduleRanks` is deliberately absent: selecting a canon by id only means something
 * where a mode registry exists, which is `mote-sort/module-order` alone.
 */
const SORT_RULE_PROPERTIES = {
  isExecutableAfterFunctions: { type: 'boolean' },
  isFactoryRankedBeforeDerivedCamelCase: { type: 'boolean' },
  isThrowGuardLazyConstEnabled: { type: 'boolean' },
  messagesLocale: { enum: ['en', 'ru'], type: 'string' },
} as const;

/**
 * Rule module as the engine builds it. ESLint's own `RuleModule` is left out on
 * purpose: it describes estree nodes, while the engine walks `TSESTree`, and the
 * two type worlds meet only in the `as unknown as` bridge of `plugin.ts`.
 */
type ScriptOrderRuleModule = {
  create: (context: ScriptOrderRuleContext) => { Program: (node: TSESTree.Program) => void };
  meta: {
    docs: { description: string };
    fixable: 'code';
    messages: typeof ORDER_MESSAGES;
    schema: NonNullable<Rule.RuleModule['meta']>['schema'];
    type: typeof ORDER_TYPE;
  };
};

/** Engine surface: package meta plus the rule modules it owns. */
type ScriptOrderEngine = {
  meta: { name: string; version: string };
  rules: { 'module-order': ScriptOrderRuleModule };
};

/** Option keys `mote-sort/module-order` accepts; anything else is a typo, so the schema rejects it. */
const ORDER_SCHEMA: NonNullable<Rule.RuleModule['meta']>['schema'] = [
  {
    additionalProperties: false,
    properties: {
      ...SORT_RULE_PROPERTIES,
      moduleRanks: { type: 'string' },
    },
    type: 'object',
  },
];

/** Canon id a consumer writes into `moduleRanks`; also the engine's last-resort layout. */
const UPPER_CAMEL_EXPORT_ID = 'upper-camel-export';

/**
 * The single framework-free canon `@mote-js/sort-core` ships: UPPER_SNAKE
 * constants, factory callables, camelCase data, `let`, functions, executable,
 * export. It carries no reactivity/macro/watch/composable recognizers — those
 * are injected by the sorter as separate descriptors.
 */
const UPPER_CAMEL_EXPORT_DEF: ScriptOrderModeDef = {
  alphabetSkipRanks: NO_SKIP,
  helperTrack: { reactiveRank: 7 },
  id: UPPER_CAMEL_EXPORT_ID,
  isUpperCamelRanking: true,
  labelsByRank: {
    2: 'types',
    3: 'UPPER constants',
    4: 'factory callables',
    5: 'camelCase data',
    6: 'let',
    7: 'functions',
    8: 'executable',
    9: 'export',
  },
  ranksByKind: {
    const: 5,
    executable: 8,
    exportClause: 9,
    factoryConst: 4,
    function: 7,
    let: 6,
    type: 2,
    upperConst: 3,
  },
};

const UPPER_SNAKE = /^[A-Z][A-Z0-9_]*$/u;

/** A gap between two neighbouring blocks may hold nothing but whitespace. */
const WHITESPACE_ONLY = /^\s*$/u;

function buildClosure(entry: ScriptOrderEntry, entriesByBinding: Map<string, ScriptOrderEntry>): Set<string> {
  const closure = new Set<string>();
  const queue = [...entry.refs];
  while (queue.length > 0) {
    const name = queue.pop();
    if (name === undefined || closure.has(name)) {
      continue;
    }
    closure.add(name);
    const refEntry = entriesByBinding.get(name);
    if (refEntry) {
      queue.push(...refEntry.refs);
    }
  }
  return closure;
}

function buildEntries(
  statements: readonly TSESTree.Node[],
  importSources: ImportSources,
  modeDef: ScriptOrderModeDef,
  moduleOrder: ResolvedModuleOrder,
): ScriptOrderEntry[] {
  const labels = modeDef.labelsByRank;
  const skipRanks = modeDef.alphabetSkipRanks;
  const entries: ScriptOrderEntry[] = [];
  statements.forEach((stmt) => {
    const info = classify(stmt, importSources, false, modeDef, moduleOrder);
    if (!info) {
      return;
    }
    const rank = resolveKindRank(info.kind, modeDef, moduleOrder);
    if (rank === undefined) {
      return;
    }
    const bindings = info.bindings ?? (info.name ? [info.name] : []);
    // perfectionist/sort-modules in the base config puts `export type` ahead of a private
    // `type`; as "eslint --fix is primary", conventions does not contradict it — inside the
    // "types" part the subgroups are: 0 — exported type, 1 — private.
    let sub = info.sub === undefined ? 0 : info.sub;
    if (modeDef.isExportedTypeRankedFirst && info.kind === 'type') {
      sub = info.isExported ? 0 : 1;
    }
    entries.push({
      bindings,
      closure: new Set(),
      index: entries.length,
      isAlphabetSkipped: skipRanks.has(rank),
      isType: info.kind === 'type',
      loadRefs: new Set(),
      name: info.name ?? null,
      partLabel: labels[rank] ?? String(rank),
      rank,
      refs: new Set(),
      stmt,
      // null — the subgroup is unproven (auto-import), so subOrder stays silent for such an entity.
      sub,
    });
  });
  return entries;
}

/**
 * Splits a body into the blocks that may travel together: one statement plus the comments written
 * above it — the way a formatter reads them, so a section banner is kept with what it introduces.
 * A comment on the closing line of the previous statement stays with that statement instead, and the
 * comment above the first statement of the body becomes a block of its own: it is read as the header
 * of the file, which no reordering of declarations should carry away.
 * `null` means the body must not be reflowed: an empty body, or a gap holding code, since such text
 * would otherwise be dropped by the move.
 */
function buildOrderBlocks(
  statements: readonly TSESTree.Node[],
  context: ScriptOrderRuleContext,
  entryByStmt: Map<TSESTree.Node, ScriptOrderEntry>,
): null | OrderBlock[] {
  const { sourceCode } = context;
  const text = sourceCode.getText();
  const comments = toFragments(sourceCode.getAllComments());
  const blocks: OrderBlock[] = [];
  let prevEnd = 0;
  let prevEndLine = 0;
  for (const stmt of statements) {
    const [start] = stmt.range;
    const gap = comments.filter((comment) => comment.end > prevEnd && comment.start < start);
    pushStatementBlock(blocks, stmt, entryByStmt.get(stmt) ?? null, gap, prevEndLine);
    prevEnd = stmt.range[1];
    prevEndLine = stmt.loc.end.line;
  }
  const first = blocks[0];
  const last = blocks.at(-1);
  if (first === undefined || last === undefined) {
    return null;
  }
  return isWhitespaceSeparated(blocks, text) ? blocks : null;
}

/**
 * Whole-body reorder as a single fix: block texts are permuted while the whitespace between them
 * keeps its shape, so packing that `declaration-spacing` tolerates is not undone. A block stays in
 * its slot when the fixer must not move it — an unranked statement, or a declaration the canon lets
 * keep its place — and a statement that reads like code (a class, a top-level `if`) is a barrier,
 * because the engine does not track what such a statement reads. The proposal is spent only when it
 * reports fewer violations than the file does, so a body the ladder cannot clean is left to a person
 * instead of being shuffled into a different complaint.
 */
function buildOrderFix(
  context: ScriptOrderRuleContext,
  statements: readonly TSESTree.Node[],
  entries: ScriptOrderEntry[],
  entriesByBinding: Map<string, ScriptOrderEntry>,
  options: SortRuleOptions,
): null | Rule.ReportFixer {
  const entryByStmt = new Map(entries.map((entry) => [entry.stmt, entry]));
  const blocks = buildOrderBlocks(statements, context, entryByStmt);
  if (blocks === null) {
    return null;
  }
  const isImport = (block: OrderBlock): boolean => isNodeType(block.stmt, 'ImportDeclaration');
  const isBarrier = (block: OrderBlock): boolean => block.entry === null && !isImport(block);
  const isFixed = (block: OrderBlock): boolean =>
    block.entry === null || !isMovableEntry(block.entry, entries, options, statements);
  const movable = blocks.filter((block) => !isFixed(block));
  if (movable.length < 2) {
    return null;
  }
  const blockByEntry = new Map<ScriptOrderEntry, OrderBlock>();
  movable.forEach((block) => {
    if (block.entry !== null) {
      blockByEntry.set(block.entry, block);
    }
  });
  const order = orderEntries(
    movable.map((block) => block.entry as ScriptOrderEntry),
    entriesByBinding,
  );
  if (order === null) {
    return null;
  }
  const sequence = placeBlocks(
    blocks,
    order.map((entry) => blockByEntry.get(entry) as OrderBlock),
    isBarrier,
    isFixed,
  );
  const laid = sequence.flatMap((block) => (block.entry === null ? [] : [block.entry]));
  if (countOrderViolations(laid, options, statements) >= countOrderViolations(entries, options, statements)) {
    return null;
  }
  const [head] = blocks;
  const tail = blocks.at(-1);
  if (head === undefined || tail === undefined) {
    return null;
  }
  const { sourceCode } = context;
  const text = sourceCode.getText();
  const gaps = blocks.slice(1).map((block, index) => text.slice(blocks[index]?.end ?? 0, block.start));
  const next = sequence
    .map((block, index) => `${index === 0 ? '' : (gaps[index - 1] ?? '')}${text.slice(block.start, block.end)}`)
    .join('');
  if (next === text.slice(head.start, tail.end)) {
    return null;
  }
  const range: [number, number] = [head.start, tail.end];
  return (fixer) => fixer.replaceTextRange(range, next);
}

function checkAlphabetEntry(
  reporter: OrderReporter,
  entry: ScriptOrderEntry,
  lastSamePart: ScriptOrderEntry | undefined,
): void {
  if (entry.isAlphabetSkipped || !lastSamePart?.name || !entry.name) {
    return;
  }
  const hasMutualBindingDependency =
    lastSamePart.bindings.some((name) => entry.closure.has(name)) ||
    entry.bindings.some((name) => lastSamePart.closure.has(name));
  if (!hasMutualBindingDependency && entry.name.localeCompare(lastSamePart.name, 'en', { numeric: true }) < 0) {
    reportThrough(reporter, {
      data: {
        name: entry.name,
        part: entry.partLabel,
        prevName: lastSamePart.name,
      },
      messageId: 'alphabet',
      node: entry.stmt,
    });
  }
}

function checkBlankLines(
  statements: readonly TSESTree.Node[],
  context: ScriptOrderRuleContext,
  isFixable = false,
): void {
  const { sourceCode } = context;
  let prev: null | TSESTree.Node = null;
  let isPreviousDeclarationMultiline = false;
  let lastImportEndLine: null | number = null;
  statements.forEach((node) => {
    if (isTailImportStatement(node)) {
      // Biome packs statements inside an import/export group, so a blank line between two of them must not be demanded.
      lastImportEndLine = node.loc.end.line;
      prev = null;
      isPreviousDeclarationMultiline = false;
      return;
    }
    const { looseCommentEndLine, top } = getGroupTop(node, sourceCode, prev);
    if (looseCommentEndLine !== null) {
      reportLooseComment(context, node, top, looseCommentEndLine, isFixable);
    }
    const isCurrentDeclarationMultiline = node.loc.end.line > top;
    if (prev && (isPreviousDeclarationMultiline || isCurrentDeclarationMultiline) && top - prev.loc.end.line < 2) {
      reportMissingBlankLine(context, node, 'blankLine', top, isFixable);
    } else if (!prev && lastImportEndLine !== null && top - lastImportEndLine < 2) {
      // perfectionist does not insert a blank line after the last import — this check owns it.
      reportMissingBlankLine(context, node, 'blankLineAfterImport', top, isFixable);
    }
    prev = node;
    isPreviousDeclarationMultiline = isCurrentDeclarationMultiline;
  });
}

// "Dependents below their dependency" outranks the alphabet: an entity lowered beneath a
// higher-ranked dependency does not sit where the alphabet would put it but where its
// dependency requires — so it takes no part in the alphabetical check.
function checkDependencyEntry(
  reporter: OrderReporter,
  entry: ScriptOrderEntry,
  entriesByBinding: Map<string, ScriptOrderEntry>,
): void {
  entry.loadRefs.forEach((refName) => {
    const target = entriesByBinding.get(refName);
    if (!target || target.index <= entry.index) {
      return;
    }
    if (isHoistedFunctionBinding(target)) {
      return;
    }
    // The compiler resolves type space lazily: an alias or interface needs no order against what it
    // names, neither another type nor a constant read through `typeof` or a computed key. An `enum`
    // is excluded — it emits a value, and a reader of it runs after the declaration.
    if (isLazyTypeEntry(entry)) {
      return;
    }
    // Mutual recursion (target depends on entry transitively): no ordering satisfies the rule.
    if (entry.bindings.some((name) => target.closure.has(name))) {
      return;
    }
    reportThrough(reporter, {
      data: { name: getEntryLabel(entry), used: refName },
      messageId: 'dependency',
      node: entry.stmt,
    });
  });
}

function checkPartOrderEntry(
  reporter: OrderReporter,
  entries: ScriptOrderEntry[],
  entry: ScriptOrderEntry,
  options: SortRuleOptions,
  statements: readonly TSESTree.Node[],
): void {
  if (entry.isHelper) {
    return;
  }
  if (isPartOrderSkippedBelowThrowGuard(entry, options, statements)) {
    return;
  }
  const higherPrev = entries.filter((prev) => prev.index < entry.index && prev.rank > entry.rank);
  if (higherPrev.length === 0) {
    return;
  }
  // Depending on ANY higher-ranked prev legalizes the position — the dependent was lowered deliberately.
  const hasDependencyOnHigherRank = higherPrev.some((prev) => prev.bindings.some((name) => entry.closure.has(name)));
  if (hasDependencyOnHigherRank) {
    return;
  }
  // But only a handler can be the offender: a helper is allowed to stand above the reactive block.
  const handlers = higherPrev.filter((prev) => !prev.isHelper);
  if (handlers.length === 0) {
    return;
  }
  const prev = handlers.at(-1);
  if (!prev) {
    return;
  }
  reportThrough(reporter, {
    data: {
      name: getEntryLabel(entry),
      part: entry.partLabel,
      prevName: getEntryLabel(prev),
      prevPart: prev.partLabel,
    },
    messageId: 'partOrder',
    node: entry.stmt,
  });
}

/** Core layout checks: the module/script ladder, driven entirely by injected `ScriptOrderModeDef`s. */
function checkProgram(
  programNode: TSESTree.Program,
  context: ScriptOrderRuleContext,
  modeDef: ScriptOrderModeDef,
  options: SortRuleOptions = {},
): void {
  const importSources = collectImportSources(programNode.body);
  checkScope(programNode.body, context, importSources, modeDef, options);
  if (modeDef.collectScopeBodies && modeDef.nestedScopeDef) {
    // A nested body is reordered by its own rules; the whole-body fix of the module never touches it.
    const nestedOptions = { ...options, isOrderFixEnabled: false };
    modeDef.collectScopeBodies(programNode.body).forEach((body) => {
      checkScope(body, context, importSources, modeDef.nestedScopeDef as ScriptOrderModeDef, nestedOptions);
    });
  }
}

function checkScope(
  statements: readonly TSESTree.Node[],
  context: ScriptOrderRuleContext,
  importSources: ImportSources,
  modeDef: ScriptOrderModeDef,
  options: SortRuleOptions = {},
): void {
  if (options.isSpacingRuleEnabled !== false) {
    checkBlankLines(statements, context);
  }
  const moduleOrder = resolveModuleOrder(options);
  const entries = buildEntries(statements, importSources, modeDef, moduleOrder);
  if (entries.length === 0) {
    return;
  }

  const knownNames = new Set(entries.flatMap((entry) => entry.bindings));
  const entriesByBinding = new Map<string, ScriptOrderEntry>();
  entries.forEach((entry) => {
    entry.bindings.forEach((name) => entriesByBinding.set(name, entry));
  });
  entries.forEach((entry) => {
    const locals = collectLocalNames(entry.stmt);
    const { loadRefs, refs } = collectRefs(entry.stmt, knownNames, locals, entry.bindings);
    entry.loadRefs = loadRefs;
    entry.refs = refs;
  });
  entries.forEach((entry) => {
    entry.closure = buildClosure(entry, entriesByBinding);
  });

  // Canon "reactive block → methods": pure helpers are split into their own track.
  if (modeDef.helperTrack) {
    classifyHelpers(entries, entriesByBinding, modeDef.helperTrack.reactiveRank);
  }

  const reporter: OrderReporter = {
    context,
    fix:
      options.isOrderFixEnabled === true
        ? buildOrderFix(context, statements, entries, entriesByBinding, options)
        : null,
  };
  runOrderChecks(entries, entriesByBinding, reporter, options, statements);
}

function checkSubOrderEntry(
  reporter: OrderReporter,
  entry: ScriptOrderEntry,
  lastRankEntry: ScriptOrderEntry | undefined,
): void {
  if (!lastRankEntry || entry.sub === null || lastRankEntry.sub === null || entry.sub >= lastRankEntry.sub) {
    return;
  }
  const hasMutualBindingDependency =
    lastRankEntry.bindings.some((name) => entry.closure.has(name)) ||
    entry.bindings.some((name) => lastRankEntry.closure.has(name));
  if (hasMutualBindingDependency) {
    return;
  }
  reportThrough(reporter, {
    data: {
      name: getEntryLabel(entry),
      part: entry.partLabel,
      prevName: getEntryLabel(lastRankEntry),
    },
    messageId: 'subOrder',
    node: entry.stmt,
  });
}

function classify(
  stmt: TSESTree.Node,
  importSources: ImportSources,
  isExported = false,
  modeDef: ScriptOrderModeDef,
  moduleOrder: ResolvedModuleOrder,
): ClassifyInfo | null {
  if (isNodeType(stmt, 'ExportAllDeclaration')) {
    return { kind: 'exportClause' };
  }
  if (isNodeType(stmt, 'ExportNamedDeclaration')) {
    return classifyExportNamed(stmt, importSources, modeDef, moduleOrder);
  }
  if (isNodeType(stmt, 'ExpressionStatement')) {
    return classifyExpressionStatement(stmt, importSources, modeDef);
  }
  const typeOrFunction = classifyTypeAndFunction(stmt, isExported, modeDef);
  if (typeOrFunction !== null) {
    return typeOrFunction;
  }
  if (!isNodeType(stmt, 'VariableDeclaration')) {
    return null;
  }
  return classifyVariableDeclaration(stmt, importSources, isExported, modeDef, moduleOrder);
}

function classifyCall(name: string, importSources: ImportSources, modeDef: ScriptOrderModeDef): ClassifyInfo | null {
  if (modeDef.exposeNames?.has(name)) {
    return { kind: 'expose' };
  }
  if (modeDef.macroSubs && Object.hasOwn(modeDef.macroSubs, name)) {
    return { kind: 'macro', sub: modeDef.macroSubs[name] };
  }
  if (modeDef.watchCallees?.has(name)) {
    return { kind: 'watch' };
  }
  if (modeDef.reactiveSubs && Object.hasOwn(modeDef.reactiveSubs, name)) {
    return { kind: 'reactive', sub: modeDef.reactiveSubs[name] };
  }
  if (modeDef.composablePattern?.test(name)) {
    return {
      kind: 'composable',
      sub: modeDef.composableSub ? modeDef.composableSub(name, importSources.get(name)) : null,
    };
  }
  return null;
}

function classifyExportNamed(
  stmt: TSESTree.ExportNamedDeclaration,
  importSources: ImportSources,
  modeDef: ScriptOrderModeDef,
  moduleOrder: ResolvedModuleOrder,
): ClassifyInfo | null {
  if (stmt.declaration) {
    return classify(stmt.declaration, importSources, true, modeDef, moduleOrder);
  }
  return stmt.source ? { kind: 'exportClause' } : null;
}

function classifyExpressionStatement(
  stmt: TSESTree.ExpressionStatement,
  importSources: ImportSources,
  modeDef: ScriptOrderModeDef,
): ClassifyInfo | null {
  const { expression } = stmt;
  if (!isNodeType(expression, 'CallExpression')) {
    return modeDef.isUpperCamelRanking ? upperCamelExecutable() : null;
  }
  const name = getCalleeName(expression);
  if (!name) {
    return modeDef.isUpperCamelRanking ? upperCamelExecutable() : null;
  }
  const byCall = classifyCall(name, importSources, modeDef);
  if (byCall) {
    return { ...byCall, name };
  }
  if (modeDef.hookPattern?.test(name)) {
    return { kind: 'hook', name };
  }
  return modeDef.isUpperCamelRanking ? upperCamelExecutable() : null;
}

// ── The "helper" track ──
// A method that does NOT read reactive state itself but is relied upon by the reactive
// block is a pure helper: it must stand above its dependents (the dependency check
// guarantees that) and it does NOT have to stand below the reactive block. Such methods
// are split into their own alphabetical track so that their ordering does not collide
// with handlers (methods that read state).
function classifyHelpers(
  entries: ScriptOrderEntry[],
  entriesByBinding: Map<string, ScriptOrderEntry>,
  reactiveRank: number,
): void {
  const isPureMethod = (entry: ScriptOrderEntry): boolean =>
    entry.rank === reactiveRank + 1 &&
    ![...entry.closure].some((name) => {
      const target = entriesByBinding.get(name);
      return target && target.rank === reactiveRank;
    });
  const helpers = new Set<ScriptOrderEntry>();
  const queue: ScriptOrderEntry[] = [];
  const enqueue = (name: string): void => {
    const target = entriesByBinding.get(name);
    if (target && isPureMethod(target) && !helpers.has(target)) {
      helpers.add(target);
      queue.push(target);
    }
  };
  // Roots: reactive entities that reference a pure method.
  entries.forEach((entry) => {
    if (entry.rank === reactiveRank) {
      entry.refs.forEach(enqueue);
    }
  });
  // Transitively through pure methods.
  while (queue.length > 0) {
    queue.pop()?.refs.forEach(enqueue);
  }
  entries.forEach((entry) => {
    entry.isHelper = helpers.has(entry);
  });
}

function classifyTypeAndFunction(
  stmt: TSESTree.Node,
  isExported: boolean,
  modeDef: ScriptOrderModeDef,
): ClassifyInfo | null {
  if (isTypeDeclaration(stmt)) {
    const id = 'id' in stmt && isNodeType(stmt.id, 'Identifier') ? stmt.id.name : null;
    return { isExported, kind: 'type', name: id };
  }
  if (modeDef.isUpperCamelRanking && isNodeType(stmt, 'FunctionDeclaration')) {
    const name = stmt.id?.name ?? null;
    return { bindings: name ? [name] : [], kind: 'function', name };
  }
  return null;
}

function classifyUpperCamelVariable(
  init: TSESTree.Expression,
  bindings: string[],
  base: { bindings: string[]; name: null | string },
  moduleOrder: ResolvedModuleOrder,
): ClassifyInfo {
  const [primary] = bindings;
  if (primary && isUpperSnake(primary)) {
    return { ...base, kind: 'upperConst' };
  }
  if (
    moduleOrder.isFactoryRankedBeforeDerivedCamelCase &&
    isNodeType(init, 'CallExpression') &&
    primary &&
    /^[a-z]/.test(primary)
  ) {
    return { ...base, kind: 'factoryConst' };
  }
  return { ...base, kind: 'const' };
}

function classifyVariableDeclaration(
  stmt: TSESTree.VariableDeclaration,
  importSources: ImportSources,
  isExported: boolean,
  modeDef: ScriptOrderModeDef,
  moduleOrder: ResolvedModuleOrder,
): ClassifyInfo | null {
  const [declarator] = stmt.declarations;
  const bindings = flatten(getBindingNames(declarator.id));
  const base = { bindings, name: bindings.length === 1 ? (bindings[0] ?? null) : null };
  if (stmt.kind === 'let') {
    return { ...base, kind: 'let' };
  }
  const { init } = declarator;
  if (init === null) {
    return { ...base, kind: 'const' };
  }
  const fromInit = classifyVariableInit(init, base, importSources, isExported, modeDef);
  if (fromInit !== null) {
    return fromInit;
  }
  if (modeDef.isUpperCamelRanking) {
    return classifyUpperCamelVariable(init, bindings, base, moduleOrder);
  }
  return { ...base, kind: 'const' };
}

function classifyVariableInit(
  init: TSESTree.Expression,
  base: { bindings: string[]; name: null | string },
  importSources: ImportSources,
  isExported: boolean,
  modeDef: ScriptOrderModeDef,
): ClassifyInfo | null {
  if (isNodeType(init, 'ArrowFunctionExpression') || isNodeType(init, 'FunctionExpression')) {
    if (modeDef.isUpperCamelRanking) {
      return null;
    }
    return { ...base, kind: isExported ? 'exportedMethod' : 'method' };
  }
  if (isNodeType(init, 'CallExpression')) {
    const name = getCalleeName(init);
    if (modeDef.storeCallees?.has(name)) {
      return { ...base, kind: isExported ? 'exportedMethod' : 'method' };
    }
    const byCall = classifyCall(name, importSources, modeDef);
    if (byCall) {
      return { ...base, ...byCall };
    }
  }
  return null;
}

function collectBindingsBetween(
  statements: readonly TSESTree.Node[],
  guardIndex: number,
  entryIndex: number,
): Set<string> {
  const names = new Set<string>();
  for (let index = guardIndex + 1; index < entryIndex; index++) {
    const stmt = statements[index];
    if (!stmt) {
      continue;
    }
    const declaration = isNodeType(stmt, 'ExportNamedDeclaration') ? stmt.declaration : stmt;
    if (!declaration || !isNodeType(declaration, 'VariableDeclaration')) {
      continue;
    }
    for (const declarator of declaration.declarations) {
      if (isNodeType(declarator.id, 'Identifier')) {
        names.add(declarator.id.name);
      }
    }
  }
  return names;
}

function collectImportSources(statements: readonly TSESTree.Node[]): ImportSources {
  const importSources = new Map<string, string>();
  statements.forEach((stmt) => {
    if (!isNodeType(stmt, 'ImportDeclaration')) {
      return;
    }
    stmt.specifiers.forEach((spec) => {
      if (!isNodeType(spec, 'ImportSpecifier') || !isNodeType(stmt.source, 'Literal')) {
        return;
      }
      const { value } = stmt.source;
      if (typeof value !== 'string') {
        return;
      }
      importSources.set(spec.local.name, value);
    });
  });
  return importSources;
}

function collectLocalNames(root: TSESTree.Node): Set<string> {
  const locals = new Set<string>();
  const visit = (node: TSESTree.Node): void => {
    if (isNodeType(node, 'FunctionExpression') || isNodeType(node, 'ArrowFunctionExpression')) {
      node.params.forEach((param) => {
        flatten(getBindingNames(param)).forEach((name) => locals.add(name));
      });
    }
    // Function parameters in a type position are bindings, not references; otherwise a
    // parameter name is wrongly counted as a dependency on an outer constant with the same name.
    if (
      isNodeType(node, 'TSFunctionType') ||
      isNodeType(node, 'TSConstructorType') ||
      isNodeType(node, 'TSCallSignatureDeclaration') ||
      isNodeType(node, 'TSMethodSignature')
    ) {
      node.params.forEach((param) => {
        flatten(getBindingNames(param)).forEach((name) => locals.add(name));
      });
    }
    // Any declaration is local to its own scope and shadows an outer entity with the same name.
    if (isNodeType(node, 'VariableDeclarator')) {
      flatten(getBindingNames(node.id)).forEach((name) => locals.add(name));
    }
    walkChildren(node, visit);
  };
  walkChildren(root, visit);
  return locals;
}

/**
 * Names the statement reads: `refs` is everything the text mentions, `loadRefs` only what the
 * evaluation of the statement itself reads. A binding named under a function body is read when that
 * body runs, so the declaration stays legal above it — that is what lets a route table hold a
 * callback over a helper declared further down.
 */
function collectRefs(
  root: TSESTree.Node,
  knownNames: Set<string>,
  locals: Set<string>,
  ownBindings: string[],
): { loadRefs: Set<string>; refs: Set<string> } {
  const refs = new Set<string>();
  const loadRefs = new Set<string>();
  let deferred = 0;

  /** A mention that counts as a read: not a name the statement shadows, not one it declares itself. */
  const noteRead = (node: TSESTree.Identifier): void => {
    if (!knownNames.has(node.name) || locals.has(node.name) || ownBindings.includes(node.name)) {
      return;
    }
    refs.add(node.name);
    if (deferred === 0) {
      loadRefs.add(node.name);
    }
  };

  const visit = (node: TSESTree.Node): void => {
    if (isNodeType(node, 'Identifier')) {
      noteRead(node);
      return;
    }
    if (isDeferredBody(node)) {
      deferred += 1;
      walkChildren(node, visit);
      deferred -= 1;
      return;
    }
    if (isNodeType(node, 'MemberExpression') && !node.computed) {
      visit(node.object);
      return;
    }
    if (isPlainProperty(node)) {
      visit(node.value);
      return;
    }
    // A member name in a type literal labels a slot; it never reads the binding of that name, so
    // counting it as a reference pins the declaration under an unrelated constant.
    if (isNamedSignatureKey(node)) {
      const { key } = node;
      walkChildren(node, (child) => {
        if (child !== key) {
          visit(child);
        }
      });
      return;
    }
    if (isClassMember(node)) {
      return;
    }
    walkChildren(node, visit);
  };
  visit(root);
  return { loadRefs, refs };
}

/**
 * How many violations a layout of the same body would report. Indices are renumbered to the
 * candidate order and the entries are copies, so the file's own report list stays untouched.
 */
function countOrderViolations(
  entries: ScriptOrderEntry[],
  options: SortRuleOptions,
  statements: readonly TSESTree.Node[],
): number {
  const copies = entries.map((entry, index) => ({ ...entry, index }));
  const byBinding = new Map<string, ScriptOrderEntry>();
  copies.forEach((entry) => {
    entry.bindings.forEach((name) => byBinding.set(name, entry));
  });
  let count = 0;
  const counter: OrderReporter = {
    context: {
      options: [],
      report() {
        count += 1;
      },
    } as unknown as ScriptOrderRuleContext,
    fix: null,
  };
  runOrderChecks(copies, byBinding, counter, options, statements);
  return count;
}

/**
 * Builds a `module-order` rule from a registry of mode descriptors. The canon is
 * picked by the `moduleRanks` rule option; an unknown id falls back to
 * `defaultMode`. Keeping the engine data-driven means `@mote-js/*` can expose a
 * neutral canon while the sorter injects its framework-specific descriptors
 * elsewhere.
 *
 * @param modes Mode-id keyed descriptors.
 * @param [options.defaultMode] Mode id used when `moduleRanks` is unset/unknown.
 */
function createScriptOrderEngine(
  modes: Record<string, ScriptOrderModeDef>,
  { defaultMode = UPPER_CAMEL_EXPORT_ID }: { defaultMode?: string } = {},
): ScriptOrderEngine {
  return {
    meta: { name: SORT_CORE_NAME, version: SORT_CORE_VERSION },
    rules: {
      'module-order': {
        create(context: ScriptOrderRuleContext) {
          const options = readRuleOptions(context);
          return {
            Program(node: TSESTree.Program) {
              if (hasProgramParent(node)) {
                return;
              }
              const modeDef = resolveModeDef(options, modes, defaultMode);
              checkProgram(node, context, modeDef, {
                ...options,
                isOrderFixEnabled: true,
                isSpacingRuleEnabled: false,
              });
            },
          };
        },
        meta: {
          docs: {
            description: 'Part order inside .ts modules, following the injected ranking canon.',
          },
          fixable: 'code',
          messages: ORDER_MESSAGES,
          schema: ORDER_SCHEMA,
          type: ORDER_TYPE,
        },
      },
    },
  };
}

function flatten(values: (null | string | string[] | undefined)[]): string[] {
  return values.reduce<string[]>((acc, value) => {
    if (Array.isArray(value)) {
      return acc.concat(flatten(value));
    }
    if (value) {
      return acc.concat([value]);
    }
    return acc;
  }, []);
}

function getBindingNames(pattern: null | TSESTree.Node | undefined): string[] {
  if (!pattern) {
    return [];
  }
  if (isNodeType(pattern, 'Identifier')) {
    return [pattern.name];
  }
  if (isNodeType(pattern, 'ObjectPattern')) {
    return pattern.properties.flatMap((prop) =>
      isNodeType(prop, 'Property') ? getBindingNames(prop.value as TSESTree.Node) : [],
    );
  }
  if (isNodeType(pattern, 'ArrayPattern')) {
    return pattern.elements.flatMap((element) => (element ? getBindingNames(element) : []));
  }
  return [];
}

function getCalleeName(node: TSESTree.CallExpression): string {
  return isNodeType(node.callee, 'Identifier') ? node.callee.name : '';
}

/** Name a spacing report shows: the declaration's own, or the neutral text for a nameless one. */
function getDeclarationLabel(node: TSESTree.Node): string {
  return getDeclarationName(node) ?? FALLBACK_NAME;
}

function getDeclarationName(node: TSESTree.Node): null | string {
  if (isNodeType(node, 'ExportNamedDeclaration')) {
    // a pure re-export (export { x } / export type { x } from) — there is no declaration and no single name
    if (!node.declaration) {
      return null;
    }
    return getDeclarationName(node.declaration);
  }
  if (isNodeType(node, 'VariableDeclaration')) {
    const [declarator] = node.declarations;
    return isNodeType(declarator.id, 'Identifier') ? declarator.id.name : null;
  }
  if ('id' in node && node.id !== null && isNodeType(node.id, 'Identifier')) {
    return node.id.name;
  }
  return null;
}

function getEntryLabel(entry: ScriptOrderEntry): string {
  return entry.name ?? entry.bindings.join(', ');
}

function getGroupTop(node: TSESTree.Node, sourceCode: SourceCode, prev: null | TSESTree.Node): GroupTop {
  const prevEnd = prev === null ? 0 : prev.loc.end.line;
  const comments = sourceCode
    .getCommentsBefore(node as Parameters<SourceCode['getCommentsBefore']>[0])
    .filter((comment) => comment.loc !== null && comment.loc !== undefined && comment.loc.start.line > prevEnd);
  let top = node.loc.start.line;
  let looseCommentEndLine: null | number = null;
  for (let i = comments.length - 1; i >= 0; i -= 1) {
    const comment = comments[i];
    if (comment === undefined) {
      break;
    }
    const commentLoc = comment.loc;
    if (commentLoc === null || commentLoc === undefined) {
      break;
    }
    if (!isJsDoc(comment)) {
      break;
    }
    const nextComment = comments[i + 1];
    const nextCommentLoc = nextComment?.loc;
    const nextTop = nextCommentLoc === undefined || nextCommentLoc === null ? top : nextCommentLoc.start.line;
    if (nextTop - commentLoc.end.line > 1) {
      looseCommentEndLine = commentLoc.end.line;
      break;
    }
    top = commentLoc.start.line;
  }
  return { looseCommentEndLine, top };
}

/**
 * Whitespace fixes of `declaration-spacing`. The reports point at lines — a group top, a JSDoc that
 * lost its declaration — so the ranges are resolved through `getIndexFromLoc` instead of a node.
 */
function getSpacingFix(
  context: ScriptOrderRuleContext,
  isTightenComment: boolean,
  top: number,
  looseCommentEndLine: null | number,
): null | Rule.ReportFixer {
  const lineStart = (line: number): number => context.sourceCode.getIndexFromLoc({ column: 0, line });
  if (isTightenComment) {
    if (looseCommentEndLine === null) {
      return null;
    }
    const range: [number, number] = [lineStart(looseCommentEndLine + 1), lineStart(top)];
    return (fixer) => fixer.removeRange(range);
  }
  const range: [number, number] = [lineStart(top), lineStart(top)];
  return (fixer) => fixer.insertTextBeforeRange(range, '\n');
}

function hasProgramParent(node: TSESTree.Program): boolean {
  return Boolean((node as TSESTree.Node & { parent?: null | TSESTree.Node }).parent);
}

/** A class body owns its members: neither a method nor a field reads the module scope when it runs. */
function isClassMember(node: TSESTree.Node): boolean {
  return isNodeType(node, 'MethodDefinition') || isNodeType(node, 'PropertyDefinition');
}

/** Bodies that run later than the statement holding them: their reads are never load-time. */
function isDeferredBody(node: TSESTree.Node): boolean {
  return (
    isNodeType(node, 'ArrowFunctionExpression') ||
    isNodeType(node, 'FunctionDeclaration') ||
    isNodeType(node, 'FunctionExpression')
  );
}

/** Whether the ladder really has to keep `target` above `entry` — the exemptions of `checkDependencyEntry`. */
function isEnforcedDependency(entry: ScriptOrderEntry, target: ScriptOrderEntry): boolean {
  if (isHoistedFunctionBinding(target)) {
    return false;
  }
  // Type space is resolved lazily, so only the alphabet orders such entries; the dependency check
  // could not be satisfied by moving a type anyway — the ladder keeps the type part above its values.
  if (isLazyTypeEntry(entry)) {
    return false;
  }
  // Mutual recursion has no legal order, so the rule exempts it and so does the fixer.
  return !entry.bindings.some((name) => target.closure.has(name));
}

/** A FunctionDeclaration in a module body is hoisted — references "above" it in the file are legal. */
function isHoistedFunctionBinding(target: ScriptOrderEntry): boolean {
  // `export function f() {}` is the same hoisted declaration behind an export wrapper, and an exported
  // helper is exactly what the ladder puts above its callers: making it a dependency anchor would force
  // the whole call graph into bottom-up order and switch the alphabetical check off inside «functions».
  const declaration = isNodeType(target.stmt, 'ExportNamedDeclaration') ? target.stmt.declaration : target.stmt;
  return isNodeType(declaration ?? target.stmt, 'FunctionDeclaration');
}

function isJsDoc(comment: { type: string; value: string }): boolean {
  return comment.type === 'Block' && comment.value.startsWith('*');
}

/**
 * Is the entry a declaration that lives only in type space? Such an entry names its references
 * without reading them at run time, so no placement is forced below them.
 */
function isLazyTypeEntry(entry: ScriptOrderEntry): boolean {
  if (!entry.isType) {
    return false;
  }
  const declaration = isNodeType(entry.stmt, 'ExportNamedDeclaration') ? entry.stmt.declaration : entry.stmt;
  return !isNodeType(declaration ?? entry.stmt, 'TSEnumDeclaration');
}

function isLoadTimeThrowGuard(stmt: TSESTree.Node): boolean {
  return isNodeType(stmt, 'IfStatement') && isThrowOnlyConsequent(stmt.consequent);
}

/**
 * Whether the canon has one definite place for a declaration. A helper floats above the reactive
 * block, a declaration pinned by a higher-ranked dependency stands where its dependency put it, a
 * `const` under a load-time `throw` guard reads that guard, and an unproven subgroup has no rung to
 * sort into — each keeps its slot while the rest of the body is ordered around it.
 */
function isMovableEntry(
  entry: ScriptOrderEntry,
  entries: ScriptOrderEntry[],
  options: SortRuleOptions,
  statements: readonly TSESTree.Node[],
): boolean {
  return (
    !entry.isHelper &&
    entry.sub !== null &&
    !isPinnedByHigherDependency(entry, entries) &&
    !isPartOrderSkippedBelowThrowGuard(entry, options, statements)
  );
}

/** A type-literal member written with a plain name key: the key labels a slot, it never reads a binding. */
function isNamedSignatureKey(node: TSESTree.Node): node is TSESTree.TSMethodSignature | TSESTree.TSPropertySignature {
  return (
    (isNodeType(node, 'TSMethodSignature') || isNodeType(node, 'TSPropertySignature')) &&
    !node.computed &&
    isNodeType(node.key, 'Identifier')
  );
}

function isNodeType<Type extends string>(
  node: TSESTree.Node,
  type: Type,
): node is Extract<TSESTree.Node, { type: Type }> {
  return (node.type as string) === type;
}

function isPartOrderSkippedBelowThrowGuard(
  entry: ScriptOrderEntry,
  options: SortRuleOptions,
  statements: readonly TSESTree.Node[],
): boolean {
  if (!isThrowGuardLazyConstEnabled(options)) {
    return false;
  }
  const entryIndex = statements.indexOf(entry.stmt);
  if (entryIndex < 0) {
    return false;
  }
  let guardIndex = -1;
  for (let index = entryIndex - 1; index >= 0; index--) {
    const stmt = statements[index];
    if (stmt && isLoadTimeThrowGuard(stmt)) {
      guardIndex = index;
      break;
    }
  }
  if (guardIndex < 0) {
    return false;
  }
  const exportDecl =
    isNodeType(entry.stmt, 'ExportNamedDeclaration') && entry.stmt.declaration !== null ? entry.stmt.declaration : null;
  const isVariable =
    isNodeType(entry.stmt, 'VariableDeclaration') ||
    (exportDecl !== null && isNodeType(exportDecl, 'VariableDeclaration'));
  if (!isVariable) {
    return false;
  }
  const between = collectBindingsBetween(statements, guardIndex, entryIndex);
  for (const ref of entry.refs) {
    if (between.has(ref)) {
      return false;
    }
  }
  return true;
}

/**
 * A place the ladder would lift a declaration away from, but its own evaluation reads a higher-ranked
 * neighbour below it: the placement is deliberate, so the fixer leaves the block alone. A read made
 * inside a function body is not what holds a declaration down — that text runs later either way.
 */
function isPinnedByHigherDependency(entry: ScriptOrderEntry, entries: ScriptOrderEntry[]): boolean {
  return entries.some(
    (prev) =>
      prev.index < entry.index && prev.rank > entry.rank && prev.bindings.some((name) => entry.loadRefs.has(name)),
  );
}

/** An object-literal pair with a plain name key: the value is the read, the key is a label. */
function isPlainProperty(node: TSESTree.Node): node is TSESTree.Property {
  return isNodeType(node, 'Property') && !node.computed && isNodeType(node.key, 'Identifier');
}

/** Statements `organizeImports` regroups: their mutual spacing belongs to Biome, not to this rule. */
function isTailImportStatement(node: TSESTree.Node): boolean {
  if (isNodeType(node, 'ImportDeclaration') || isNodeType(node, 'ExportAllDeclaration')) {
    return true;
  }
  // `export { a };` and `export { a } from './a.js';` — but not `export const a = 1;`, which keeps its declaration.
  return isNodeType(node, 'ExportNamedDeclaration') && node.declaration === null;
}

/** Whether the load-time-throw allowance is on for this run of the rule. */
function isThrowGuardLazyConstEnabled(options: SortRuleOptions): boolean {
  return options.isThrowGuardLazyConstEnabled === true;
}

function isThrowOnlyConsequent(consequent: TSESTree.Node): boolean {
  if (isNodeType(consequent, 'ThrowStatement')) {
    return true;
  }
  if (isNodeType(consequent, 'BlockStatement')) {
    const [only] = consequent.body;
    return only !== undefined && isNodeType(only, 'ThrowStatement');
  }
  return false;
}

function isTypeDeclaration(
  stmt: TSESTree.Node,
): stmt is
  | TSESTree.TSEnumDeclaration
  | TSESTree.TSInterfaceDeclaration
  | TSESTree.TSMappedType
  | TSESTree.TSTypeAliasDeclaration {
  return (
    isNodeType(stmt, 'TSEnumDeclaration') ||
    isNodeType(stmt, 'TSInterfaceDeclaration') ||
    isNodeType(stmt, 'TSMappedType') ||
    isNodeType(stmt, 'TSTypeAliasDeclaration')
  );
}

function isUpperSnake(name: null | string | undefined): name is string {
  return Boolean(name && UPPER_SNAKE.test(name));
}

/** Blocks a move may pass over: the gap between neighbours holds nothing but whitespace. */
function isWhitespaceSeparated(blocks: readonly OrderBlock[], text: string): boolean {
  for (let i = 1; i < blocks.length; i += 1) {
    const prev = blocks[i - 1];
    const curr = blocks[i];
    if (prev === undefined || curr === undefined) {
      return false;
    }
    if (!WHITESPACE_ONLY.test(text.slice(prev.end, curr.start))) {
      return false;
    }
  }
  return true;
}

/**
 * One candidate layout: rungs in ladder order, inside a rung dependency-first and alphabetical —
 * the sequence the checks want. `null` — a cycle the exemptions do not cover, so there is no order
 * to propose.
 */
function orderEntries(
  entries: ScriptOrderEntry[],
  entriesByBinding: Map<string, ScriptOrderEntry>,
): null | ScriptOrderEntry[] {
  const groups = new Map<string, ScriptOrderEntry[]>();
  entries.forEach((entry) => {
    const key = `${entry.rank}:${entry.sub}`;
    const group = groups.get(key);
    if (group) {
      group.push(entry);
      return;
    }
    groups.set(key, [entry]);
  });
  const keys = [...groups.keys()].sort((a, b) => {
    const [rankA, subA] = a.split(':');
    const [rankB, subB] = b.split(':');
    return Number(rankA) - Number(rankB) || Number(subA) - Number(subB);
  });
  const rungOf = new Map(keys.map((key, index) => [key, index]));
  for (const entry of entries) {
    const from = rungOf.get(`${entry.rank}:${entry.sub}`);
    for (const ref of entry.loadRefs) {
      const target = entriesByBinding.get(ref);
      if (target === undefined || target === entry || !isEnforcedDependency(entry, target)) {
        continue;
      }
      const to = rungOf.get(`${target.rank}:${target.sub}`);
      // A dependency that keeps its slot is out of reach here; the outcome is judged once placed.
      if (to === undefined || from === undefined) {
        continue;
      }
      // A dependency the ladder ranks BELOW its dependent: no sorting serves both rungs.
      if (to > from) {
        return null;
      }
    }
  }
  const out: ScriptOrderEntry[] = [];
  for (const key of keys) {
    const ordered = orderGroup(groups.get(key) ?? [], entriesByBinding);
    if (ordered === null) {
      return null;
    }
    out.push(...ordered);
  }
  return out;
}

/**
 * Places one rung: ready declaration with the smallest name first, exactly the sequence the
 * alphabetical check wants, held back only by dependencies inside the rung. `null` — a cycle the
 * exemptions do not cover, so no ordering is provable and nothing is rewritten.
 */
function orderGroup(
  group: ScriptOrderEntry[],
  entriesByBinding: Map<string, ScriptOrderEntry>,
): null | ScriptOrderEntry[] {
  const members = new Set(group);
  const remaining = [...group];
  const placed = new Set<ScriptOrderEntry>();
  const out: ScriptOrderEntry[] = [];
  while (remaining.length > 0) {
    let pick = -1;
    remaining.forEach((entry, index) => {
      if (pick === index) {
        return;
      }
      const isReady = [...entry.loadRefs].every((ref) => {
        const target = entriesByBinding.get(ref);
        if (target === undefined || target === entry || !members.has(target) || placed.has(target)) {
          return true;
        }
        return !isEnforcedDependency(entry, target);
      });
      if (!isReady) {
        return;
      }
      if (pick < 0) {
        pick = index;
        return;
      }
      const bestName = remaining[pick]?.name ?? null;
      const { name } = entry;
      if (name !== null && (bestName === null || name.localeCompare(bestName, 'en', { numeric: true }) < 0)) {
        pick = index;
      }
    });
    if (pick < 0) {
      return null;
    }
    const [chosen] = remaining.splice(pick, 1);
    if (chosen !== undefined) {
      placed.add(chosen);
      out.push(chosen);
    }
  }
  return out;
}

/**
 * Puts the sorted blocks into the slots the moving ones vacated: a fixed block keeps its place, and
 * a barrier restarts the run, so nothing is carried across code the ladder ignores.
 */
function placeBlocks(
  blocks: readonly OrderBlock[],
  sorted: OrderBlock[],
  isBarrier: (block: OrderBlock) => boolean,
  isFixed: (block: OrderBlock) => boolean,
): OrderBlock[] {
  const segmentOf = new Map<OrderBlock, number>();
  let segment = 0;
  blocks.forEach((block) => {
    if (isBarrier(block)) {
      segment += 1;
      return;
    }
    segmentOf.set(block, segment);
  });
  const queues = new Map<number, OrderBlock[]>();
  sorted.forEach((block) => {
    const key = segmentOf.get(block) ?? 0;
    const queue = queues.get(key);
    if (queue) {
      queue.push(block);
      return;
    }
    queues.set(key, [block]);
  });
  return blocks.map((block) => {
    if (isFixed(block)) {
      return block;
    }
    return queues.get(segmentOf.get(block) ?? 0)?.shift() ?? block;
  });
}

/**
 * Open the block for one statement: the comments written above it travel along, while a comment on
 * the last line of the previous statement extends that statement's block instead.
 */
function pushStatementBlock(
  blocks: OrderBlock[],
  stmt: TSESTree.Node,
  entry: null | ScriptOrderEntry,
  gap: readonly CommentFragment[],
  prevEndLine: number,
): void {
  const [start, end] = stmt.range;
  const isTrailing = (comment: CommentFragment): boolean => prevEndLine > 0 && comment.startLine === prevEndLine;
  const trailing = gap.filter(isTrailing);
  const own = gap.filter((comment) => !isTrailing(comment));
  const [firstOwn] = own;
  const lastOwn = own.at(-1);
  const owner = blocks.at(-1);
  const lastTrailing = trailing.at(-1);
  if (owner !== undefined && lastTrailing !== undefined) {
    owner.end = lastTrailing.end;
  }
  // The comment heading the very first statement belongs to the file, not to the declaration below it.
  if (blocks.length === 0 && firstOwn !== undefined && lastOwn !== undefined) {
    blocks.push({ end: lastOwn.end, entry: null, start: firstOwn.start, stmt });
    blocks.push({ end, entry, start, stmt });
    return;
  }
  blocks.push({ end, entry, start: firstOwn?.start ?? start, stmt });
}

/**
 * The rule's own option object. Nothing is read from `settings`: a hosting lint
 * stack passes values the way a rule declares them, or the rule does not see them.
 */
function readRuleOptions(context: ScriptOrderRuleContext): SortRuleOptions {
  const [options] = context.options as readonly unknown[];
  return typeof options === 'object' && options !== null ? options : {};
}

/** A heading comment glued to the declaration below it: the blank line it lacks sits above the comment. */
function reportLooseComment(
  context: ScriptOrderRuleContext,
  node: TSESTree.Node,
  top: number,
  looseCommentEndLine: number,
  isFixable: boolean,
): void {
  reportOrder(context, {
    data: { name: getDeclarationLabel(node) },
    fix: isFixable ? getSpacingFix(context, true, top, looseCommentEndLine) : null,
    loc: { column: 1, line: looseCommentEndLine + 1 },
    messageId: 'commentTight',
    node,
  });
}

/** The blank line a declaration owes its neighbour, reported at the head of the declaration's own block. */
function reportMissingBlankLine(
  context: ScriptOrderRuleContext,
  node: TSESTree.Node,
  messageId: OrderMessageKey,
  top: number,
  isFixable: boolean,
): void {
  reportOrder(context, {
    data: { name: getDeclarationLabel(node) },
    fix: isFixable ? getSpacingFix(context, false, top, null) : null,
    loc: { column: 1, line: top },
    messageId,
    node,
  });
}

/**
 * English ships as the static `meta.messages` table, so the default locale keeps
 * `messageId`. A switched locale has no static table to render from, so its text
 * travels as a finished `message` instead.
 */
function reportOrder(context: ScriptOrderRuleContext, descriptor: OrderReportDescriptor): void {
  const { data, fix, loc, messageId, node } = descriptor;
  const locale = resolveLocale(context);
  if (locale === 'en') {
    context.report({ data, fix, loc, messageId, node });
    return;
  }
  context.report({ fix, loc, message: getMessages(locale).format(messageId, data), node });
}

/** Reports through the scope holder, spending the whole-body fix on the first violation. */
function reportThrough(reporter: OrderReporter, descriptor: OrderReportDescriptor): void {
  reportOrder(reporter.context, { ...descriptor, fix: descriptor.fix ?? reporter.fix });
  reporter.fix = null;
}

function resolveKindRank(
  kind: ClassifyKind,
  modeDef: ScriptOrderModeDef,
  moduleOrder: ResolvedModuleOrder,
): number | undefined {
  const rank = modeDef.ranksByKind[kind];
  if (rank === undefined) {
    return undefined;
  }
  if (modeDef.isUpperCamelRanking && kind === 'function') {
    return moduleOrder.isExecutableAfterFunctions ? 7 : 8;
  }
  if (modeDef.isUpperCamelRanking && kind === 'executable') {
    return moduleOrder.isExecutableAfterFunctions ? 8 : 7;
  }
  return rank;
}

function resolveModeDef(
  options: SortRuleOptions,
  modes: Record<string, ScriptOrderModeDef>,
  defaultMode: string,
): ScriptOrderModeDef {
  const requested = options.moduleRanks ?? defaultMode;
  return modes[requested] ?? modes[defaultMode] ?? UPPER_CAMEL_EXPORT_DEF;
}

function resolveModuleOrder(options: SortRuleOptions): ResolvedModuleOrder {
  return {
    isExecutableAfterFunctions: options.isExecutableAfterFunctions ?? true,
    isFactoryRankedBeforeDerivedCamelCase: options.isFactoryRankedBeforeDerivedCamelCase ?? true,
  };
}

/**
 * The ordering checks over one body, in the order the declarations stand in it. `reporter` decides
 * what a finding costs: a real report for the file, or a tally for a candidate layout.
 */
function runOrderChecks(
  entries: ScriptOrderEntry[],
  entriesByBinding: Map<string, ScriptOrderEntry>,
  reporter: OrderReporter,
  options: SortRuleOptions,
  statements: readonly TSESTree.Node[],
): void {
  const lastOfPart = new Map<string, ScriptOrderEntry>();
  const lastOfRank = new Map<number, ScriptOrderEntry>();
  entries.forEach((entry) => {
    checkDependencyEntry(reporter, entry, entriesByBinding);
    if (entry.isHelper) {
      // A helper floats above the reactive block: partOrder/subOrder do not apply to it,
      // its only ordering is the alphabet inside its own track.
      const helperKey = `${entry.rank}:helper`;
      const lastHelper = lastOfPart.get(helperKey);
      lastOfPart.set(helperKey, entry);
      checkAlphabetEntry(reporter, entry, lastHelper);
      return;
    }
    checkPartOrderEntry(reporter, entries, entry, options, statements);
    const lastRankEntry = lastOfRank.get(entry.rank);
    lastOfRank.set(entry.rank, entry);
    checkSubOrderEntry(reporter, entry, lastRankEntry);
    const partKey = `${entry.rank}:${entry.sub}`;
    const lastSamePart = lastOfPart.get(partKey);
    if (isPinnedByHigherDependency(entry, entries)) {
      return;
    }
    lastOfPart.set(partKey, entry);
    checkAlphabetEntry(reporter, entry, lastSamePart);
  });
}

function toFragments(
  comments: readonly { loc?: null | { end: { line: number }; start: { line: number } }; range?: [number, number] }[],
): CommentFragment[] {
  const out: CommentFragment[] = [];
  comments.forEach((comment) => {
    const [start, end] = comment.range ?? [];
    const { loc } = comment;
    if (start === undefined || end === undefined || loc === null || loc === undefined) {
      return;
    }
    out.push({ end, start, startLine: loc.start.line });
  });
  return out;
}

function upperCamelExecutable(): ClassifyInfo {
  return { bindings: [], kind: 'executable', name: null };
}

function walkChildren(node: TSESTree.Node, visit: (child: TSESTree.Node) => void): void {
  for (const [key, value] of Object.entries(node as unknown as Record<string, unknown>)) {
    if (key === 'parent') {
      continue;
    }
    if (Array.isArray(value)) {
      value.forEach((item) => {
        if (item && typeof item === 'object' && item !== null && 'type' in item) {
          visit(item as TSESTree.Node);
        }
      });
      continue;
    }
    if (value && typeof value === 'object' && 'type' in value) {
      visit(value as TSESTree.Node);
    }
  }
}

export {
  checkBlankLines,
  checkProgram,
  checkScope,
  collectImportSources,
  createScriptOrderEngine,
  ORDER_MESSAGES,
  resolveModeDef,
  SORT_RULE_PROPERTIES,
  UPPER_CAMEL_EXPORT_DEF,
  UPPER_CAMEL_EXPORT_ID,
};
