import type { TSESTree } from '@typescript-eslint/utils';
import type { ESLint, Rule } from 'eslint';

type ClassifyKind =
  | 'composable'
  | 'const'
  | 'executable'
  | 'exportClause'
  | 'exportedMethod'
  | 'expose'
  | 'factoryConst'
  | 'function'
  | 'hook'
  | 'let'
  | 'macro'
  | 'method'
  | 'reactive'
  | 'type'
  | 'upperConst'
  | 'watch';

type ClassifyInfo = {
  bindings?: string[];
  isExported?: boolean;
  kind: ClassifyKind;
  name?: null | string;
  sub?: null | number;
};

type GroupTop = {
  looseCommentEndLine: null | number;
  top: number;
};

type ImportSources = Map<string, string>;

type LabelByRankTable = Record<number, string>;

/** Report language of the engine rules. */
type MessagesLocale = 'en' | 'ru';

type RankByKindTable = Partial<Record<ClassifyKind, number>>;

type ResolvedModuleOrder = {
  isExecutableAfterFunctions: boolean;
  isFactoryRankedBeforeDerivedCamelCase: boolean;
};

type ScriptOrderEntry = {
  bindings: string[];
  closure: Set<string>;
  index: number;
  isAlphabetSkipped: boolean;
  isHelper?: boolean;
  isType: boolean;
  /**
   * Bindings the statement reads while it is evaluated, `refs` minus what a nested function body
   * reads later. Only these can be blocked by a declaration standing below, so only these are
   * checked against the "dependent below its dependency" rule.
   */
  loadRefs: Set<string>;
  name: null | string;
  partLabel: string;
  rank: number;
  refs: Set<string>;
  stmt: TSESTree.Node;
  sub: null | number;
};

/** Mode identifier; resolved to a `ScriptOrderModeDef` by the engine's registry. */
type ScriptOrderMode = string;

/**
 * A single ordering canon expressed as data. The engine core is framework-free:
 * every name-shaped recognizer (framework macros, reactivity, watchers,
 * composables, lifecycle hooks, stores) and every part layout arrives through
 * this descriptor rather than living in the engine. A mote-js consumer builds one
 * neutral descriptor; the sorter builds its own framework-specific descriptors
 * and injects them, so framework knowledge never enters `@mote-js/*`.
 */
type ScriptOrderModeDef = {
  /** Ranks whose members are ordered alphabetically are skipped. */
  alphabetSkipRanks: Set<number>;
  /** Extracts nested-scope bodies (composable/store setups) checked under `nestedScopeDef`. */
  collectScopeBodies?: (statements: readonly TSESTree.Node[]) => TSESTree.Node[][];
  composablePattern?: RegExp;
  /** Resolves a composable's sub-bucket (route → stores → others → local); framework-owned. */
  composableSub?: (name: string, importSource: string | undefined) => null | number;
  exposeNames?: Set<string>;
  /** When set, pure helpers (methods that only feed reactivity) split into their own track. */
  helperTrack?: { reactiveRank: number };
  hookPattern?: RegExp;
  /** Canon id a consumer writes into `moduleRanks`; also the key of the registry entry. */
  id: string;
  /** `export type` ranks ahead of a private `type` in the same part. */
  isExportedTypeRankedFirst?: boolean;
  /** UPPER_SNAKE / factory / function-vs-executable ranking (mote-js module canon). */
  isUpperCamelRanking?: boolean;
  labelsByRank: LabelByRankTable;
  macroSubs?: Record<string, number>;
  /** Descriptor applied to the scope bodies `collectScopeBodies` extracts. */
  nestedScopeDef?: ScriptOrderModeDef;
  ranksByKind: RankByKindTable;
  reactiveSubs?: Record<string, number>;
  storeCallees?: Set<string>;
  watchCallees?: Set<string>;
};

type ScriptOrderRuleContext = Rule.RuleContext;

/**
 * A plugin the engine emits. `rules` is always there, and the rule modules are named
 * through ESLint's own types, so the declaration file of the package stays portable.
 */
type SortCorePlugin = ESLint.Plugin & { rules: Record<string, Rule.RuleModule> };

/**
 * Options of the engine rules. They arrive only as rule options: the engine never
 * reads `settings`, so a lint stack that hosts it cannot leak values into it behind
 * the rule's back.
 */
type SortRuleOptions = {
  /** A `function` declaration ranks above top-level executable code; an export still closes the module. */
  isExecutableAfterFunctions?: boolean;
  /** Keep `const name = call()` above other camelCase data. */
  isFactoryRankedBeforeDerivedCamelCase?: boolean;
  /**
   * Engine-internal: the module body may be rewritten by a whole-body fix. Only the Program-level
   * scope gets it — a nested body is reordered by its own checks, never swept up by the module fix.
   */
  isOrderFixEnabled?: boolean;
  /** Engine-internal: `module-order` leaves blank-line reports to `declaration-spacing`. */
  isSpacingRuleEnabled?: boolean;
  /** Tolerate a `const` that only reads a value established by a load-time `throw` guard above it. */
  isThrowGuardLazyConstEnabled?: boolean;
  /** Report language; `en` reports by message id, any other locale ships a finished text. */
  messagesLocale?: MessagesLocale;
  /** Canon id resolved in the engine's mode registry; read only by `module-order`, the single rule that owns a registry. */
  moduleRanks?: string;
};

export type {
  ClassifyInfo,
  ClassifyKind,
  GroupTop,
  ImportSources,
  LabelByRankTable,
  MessagesLocale,
  RankByKindTable,
  ResolvedModuleOrder,
  ScriptOrderEntry,
  ScriptOrderMode,
  ScriptOrderModeDef,
  ScriptOrderRuleContext,
  SortCorePlugin,
  SortRuleOptions,
};
