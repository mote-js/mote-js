import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import js from '@eslint/js';
import markdown from '@eslint/markdown';
import { type CreateMoteEslintStackOptions, createMoteEslintStack } from '@mote-js/eslint-plugin';
import { includeIgnoreFile } from 'eslint/config';
import codeSort from 'eslint-plugin-code-sort';
import jsdoc from 'eslint-plugin-jsdoc';
import perfectionist from 'eslint-plugin-perfectionist';
import unicorn from 'eslint-plugin-unicorn';
import unusedImports from 'eslint-plugin-unused-imports';
import globals from 'globals';
import ts from 'typescript-eslint';

import { DECLARATION_SPACING_RULE, MODULE_ORDER_RULE, mergeOrderingRules } from './engine-rules.js';

import type { MessagesLocale } from '@mote-js/sort-core';
import type { Linter } from 'eslint';
import type { MoteLintValues } from './mote-lint-values.js';

type RecommendedEslintStackOptions = {
  capabilities?: CreateMoteEslintStackOptions['capabilities'];
  /**
   * Reads an ignore file into the stack, on by default: `true` takes `<cwd>/.gitignore`, a string names
   * another file, `false` opts out. See {@link resolveGitignoreConfigs}.
   */
  gitignore?: boolean | string;
  /**
   * Whether the config is evaluated for a gate rather than an editor. Omit it: the default reads `CI` and
   * the npm/pnpm lifecycle name, so `prebuild`/`lint` scripts already count as a gate locally, and only a
   * host with a different environment (a runner that exports neither) passes an explicit value.
   * @default auto-detected
   */
  isCI?: boolean;
  messagesLocale?: MessagesLocale;
  /**
   * Instances the stack registers under its own plugin names — for the repository that develops such a
   * plugin itself and must lint against its working tree rather than against the registry copy. ESLint 10
   * merges `plugins` by reference identity and refuses a second object under one name, so the built copy
   * cannot arrive as an extra block; see {@link replaceRegisteredPlugins}. A name the stack does not bind
   * answers as an error instead of being added.
   */
  plugins?: Record<string, StackPlugin>;
  rules?: Record<string, Linter.RuleEntry>;
  /** Options of the `@mote-js` hygiene layer of the stack. */
  stackOptions?: CreateMoteEslintStackOptions;
  /** Values handed to the ordering rules: canon, ranking allowances, throw-guard switch. */
  values?: Partial<MoteLintValues>;
};

/**
 * Shape of one plugin object as ESLint wants it. Taken from the config type rather than named: ESLint 10
 * exports `Plugin` on its own namespace only, and `Linter.Config['plugins']` is what the stack fills in.
 */
type StackPlugin = NonNullable<Linter.Config['plugins']>[string];

/**
 * Files the stack lints without a TypeScript project: a config or a build script runs under Node, outside
 * any `tsc` include, so `projectService` is never switched on for them. The typed layer drops these globs and
 * {@link createUntypedTailLayer} switches the type-aware rules off for them together with
 * {@link UNTYPED_MD_GLOBS} — one source for both halves, so a file can never end up typed by one layer and
 * untyped by the other, which is what makes ESLint abort the whole run rather than one file.
 */
const UNTYPED_JS_GLOBS = [
  '**/*.config.js',
  '**/*.config.mjs',
  '**/*.config.ts',
  '**/*.d.ts',
  '**/bin/**/*.js',
  '**/bin/**/*.mjs',
  '**/nano-staged.js',
];

/**
 * The virtual paths a Markdown code fence produces (`README.md/0_0.js`). No `tsconfig` resolves them, so the
 * same rule that crashes on a config file crashes on a documentation sample — and the sample is the one a
 * consumer repo cannot fix by adding the file to its project.
 */
const UNTYPED_MD_GLOBS = ['**/*.md/**'];

function createRecommendedEslintStack(options: RecommendedEslintStackOptions = {}): Linter.Config[] {
  const isCI =
    options.isCI ??
    (process.env.CI === 'true' ||
      (process.env.npm_lifecycle_event ?? '').includes('build') ||
      (process.env.npm_lifecycle_event ?? '').includes('lint'));

  const messagesLocale = options.messagesLocale ?? 'en';
  // Defaults land before the host overrides: a host spreading `{ hygiene: 'recommended' }` keeps
  // the template layer on, and opts out only through an explicit `hasTemplateAttributeRules: false`.
  const capabilities: NonNullable<CreateMoteEslintStackOptions['capabilities']> = {
    hasTemplateAttributeRules: true,
    hygiene: 'recommended',
    ...options.capabilities,
  };
  const stackRules = options.rules ?? {};

  // The sorter rules take their options from the composer's values; the hygiene
  // layer below receives the same rule map and merges its own rules into it.
  // Both ordering rules are on by default: the canon they enforce is the contract of the stack rather
  // than a per-host opt-in, so a host writes them only to change the severity or to switch one off.
  const orderingRules: Record<string, Linter.RuleEntry> = {
    [DECLARATION_SPACING_RULE]: 'error',
    [MODULE_ORDER_RULE]: 'error',
    ...stackRules,
  };
  mergeOrderingRules(orderingRules, options.values, messagesLocale);

  const configs: Linter.Config[] = [
    ...resolveGitignoreConfigs(options.gitignore),

    {
      // Minified assets are the one machine output Git keeps tracking — a vendored library arrives as
      // `vendor/foo.min.js` — so the ignore-file layer above cannot skip them. Parsing one reports hundreds
      // of findings about code nobody wrote, which is why every host asked for this pattern by hand.
      ignores: ['**/*.min.*'],
    },

    js.configs.recommended,
    ...ts.configs.strictTypeChecked,
    ...markdown.configs.processor,

    {
      languageOptions: {
        globals: { ...globals.browser, ...globals.node },
      },
    },

    {
      plugins: {
        jsdoc,
        unicorn,
        'unused-imports': unusedImports,
      },
    },

    {
      rules: {
        '@typescript-eslint/consistent-type-definitions': ['error', 'type'],
        '@typescript-eslint/consistent-type-imports': ['error', { prefer: 'type-imports' }],
        '@typescript-eslint/explicit-function-return-type': ['error', { allowExpressions: true }],
        // Off by design, not by omission. `noUncheckedIndexedAccess` is on, so every `parts[i]` comes back as
        // `T | undefined` even inside a loop the code just bounded by `parts.length`, and the honest way to
        // say "this index is in range" is the postfix `!` — a guard branch would turn a real bug into a
        // passing no-op. The rule also cannot serve as a lie detector while the same stack lets `as` state
        // the same thing in a longer spelling, which the DOM and AST layers of this stack use freely.
        '@typescript-eslint/no-non-null-assertion': 'off',
        '@typescript-eslint/no-unused-vars': 'off',
        '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
        complexity: ['error', 15],
        'consistent-return': 'error',
        curly: ['error', 'all'],
        'default-case-last': 'error',
        eqeqeq: 'error',
        'func-style': ['error', 'declaration', { allowArrowFunctions: true }],
        'guard-for-in': 'error',
        // `_` is the placeholder the unused-variable patterns below allow: a name shorter than the floor is
        // exactly how an intentionally unused parameter is written, so the length floor must not reject it.
        // `a`/`b` are the comparator pair of `sort`, `c` is one character of a scanned string — both are
        // read better short than renamed to something the surrounding loop has to spell out twice.
        'id-length': ['error', { exceptions: ['_', 'a', 'b', 'c', 'i', 'j', 'k'], min: 2 }],
        'jsdoc/no-types': 'error',
        'jsdoc/require-param-type': 'off',
        'jsdoc/require-returns-type': 'off',
        'max-params': ['error', 5],
        'no-console': [isCI ? 'error' : 'off', { allow: ['error', 'info', 'warn'] }],
        'no-debugger': isCI ? 'error' : 'off',
        'no-dupe-keys': 'error',
        // Off by design, not by omission. The import layout of this stack puts `import type { … }` in a
        // group of its own, so a module legitimately appears twice — and the rule cannot see the split
        // (its type-aware twin was dropped in typescript-eslint v8). Two *value* imports of one module
        // are what the rule would catch, and the formatter already merges those.
        'no-duplicate-imports': 'off',
        'no-else-return': 'error',
        'no-empty': ['error', { allowEmptyCatch: true }],
        'no-empty-function': ['error', { allow: ['arrowFunctions'] }],
        'no-extra-boolean-cast': 'error',
        'no-implicit-coercion': 'error',
        'no-inner-declarations': 'error',
        'no-labels': 'error',
        'no-lone-blocks': 'error',
        'no-lonely-if': 'error',
        'no-negated-condition': 'error',
        'no-nested-ternary': 'error',
        'no-new': 'error',
        'no-new-wrappers': 'error',
        'no-restricted-globals': ['error', { message: 'Use Number.isNaN instead.', name: 'isNaN' }],
        'no-return-assign': ['error', 'always'],
        'no-self-compare': 'error',
        'no-undef': 'off',
        'no-unneeded-ternary': 'error',
        'no-unused-vars': 'off',
        'no-useless-catch': 'error',
        'no-useless-concat': 'error',
        'no-useless-rename': 'error',
        'no-useless-return': 'error',
        'no-var': 'error',
        'object-shorthand': ['error', 'always', { avoidExplicitReturnArrows: true }],
        'one-var': ['error', 'never'],
        'prefer-const': 'error',
        // Only the object shape: `const [first] = list` hides which slot is taken and reads worse than
        // `list[0]` under `noUncheckedIndexedAccess`, while `({ name } = item)` states the field it wants.
        'prefer-destructuring': [
          'error',
          { AssignmentExpression: { array: false, object: true }, VariableDeclarator: { array: false, object: true } },
        ],
        'prefer-exponentiation-operator': 'error',
        'prefer-rest-params': 'error',
        'prefer-spread': 'error',
        'prefer-template': 'error',
        'sort-vars': 'off',
        'unicorn/consistent-function-scoping': 'error',
        'unicorn/error-message': 'error',
        'unicorn/filename-case': ['error', { cases: { kebabCase: true } }],
        'unicorn/no-instanceof-builtins': 'error',
        'unicorn/no-useless-promise-resolve-reject': 'error',
        'unicorn/no-useless-spread': 'error',
        'unicorn/no-zero-fractions': 'error',
        'unicorn/prefer-node-protocol': 'error',
        'unicorn/prefer-number-properties': 'error',
        'unicorn/prefer-string-replace-all': 'error',
        'unicorn/prefer-string-slice': 'error',
        'unused-imports/no-unused-imports': 'error',
        'unused-imports/no-unused-vars': [
          'error',
          {
            argsIgnorePattern: '^_',
            caughtErrorsIgnorePattern: '^_',
            varsIgnorePattern: '^_',
          },
        ],
        yoda: 'error',
      },
    },

    {
      files: ['**/*.ts', '**/*.js', '**/*.mjs'],
      // Build scripts and config files run under Node without a `tsc` project: type-aware linting
      // has nothing to ask them, so the project service is not enabled for them at all.
      ignores: [...UNTYPED_JS_GLOBS],
      languageOptions: {
        parserOptions: {
          projectService: true,
        },
      },
      rules: {
        // The default-export ban carries its own rule id rather than a selector here: a selector list is a
        // single rule entry, and flat config lets the last matching block win it whole, so a host that needs
        // one legal shape — a mote component module is `export default { props, ... }` — would have to switch
        // off the two restrictions below with it. As a rule, that host narrows `ignore` and keeps the rest.
        'mote/no-default-export': 'error',
        'no-restricted-syntax': [
          'error',
          {
            message: 'No inline export const in pure TS/JS modules. Export via the export { } block at the end.',
            selector: 'ExportNamedDeclaration > VariableDeclaration',
          },
          {
            message: 'Top-level callables must be function declarations, not const-bound arrows.',
            selector:
              "Program > VariableDeclaration[kind='const'] > VariableDeclarator[init.type='ArrowFunctionExpression']",
          },
        ],
        // Only the type-aware twin is configured: the base rule cannot see a `Promise`-returning signature
        // and so reports an `async` that the contract asked for. The twin reads types and stays quiet for
        // the shapes the base rule gets wrong; where even it bites — a test double mirroring an awaited
        // API — the exemption is stated once, for tests, below.
        'require-await': 'off',
      },
    },

    {
      files: ['**/*.js', '**/*.mjs'],
      ignores: ['**/*.md/**'],
      rules: {
        '@typescript-eslint/explicit-function-return-type': 'off',
        'jsdoc/no-types': 'off',
        'no-undef': 'error',
      },
    },

    perfectionist.configs['recommended-natural'],

    {
      rules: {
        'perfectionist/sort-exports': 'off',
        'perfectionist/sort-import-attributes': 'off',
        'perfectionist/sort-imports': 'off',
        'perfectionist/sort-named-exports': 'off',
        'perfectionist/sort-named-imports': 'off',
        'perfectionist/sort-objects': [
          'error',
          {
            type: 'unsorted',
            useConfigurationIf: {
              objectType: 'non-destructured',
            },
          },
          {
            order: 'asc',
            type: 'natural',
            useConfigurationIf: {
              objectType: 'destructured',
            },
          },
        ],
      },
    },

    ...createMoteEslintStack({
      ...options.stackOptions,
      capabilities,
      rules: stackRules,
    }),

    {
      plugins: {
        'code-sort': codeSort,
      },
    },

    {
      files: ['**/*.js', '**/*.mjs', '**/*.cjs', '**/*.ts', '**/*.tsx'],
      rules: orderingRules,
    },

    {
      // Documentation samples show the shape a consumer writes: a flat config is
      // `export default`, so the module-export canon of source files does not apply to a fence. The fence
      // names both halves of that canon, because the default-export ban travels as its own rule id and
      // would survive the selector block being switched off.
      ...ts.configs.disableTypeChecked,
      files: ['**/*.md/*.js', '**/*.md/*.ts'],
      rules: {
        ...ts.configs.disableTypeChecked.rules,
        'mote/no-default-export': 'off',
        'no-restricted-syntax': 'off',
      },
    },

    createUntypedTailLayer(),

    {
      // Один каталог тестов по конвенции — `tests/` рядом с модулем; `__tests__` в стек не входит.
      files: ['**/*.test.ts', '**/tests/**'],
      languageOptions: { globals: globals.vitest },
      // A test states one behaviour and is read top to bottom: its fixtures are local, its helpers are
      // private, and nothing outside the file consumes their names or their signatures. The rules below
      // protect a surface a test does not have, and where they bite they buy a rename that makes the
      // assertion harder to follow — so the file keeps the vocabulary of the behaviour it proves.
      rules: {
        '@typescript-eslint/explicit-function-return-type': 'off',
        // A test double is written against a contract the code under test suspends on — `fetch`, a
        // `Response`, a loader — and the `async` that mirrors it is the point rather than an oversight:
        // it keeps the stub shaped like the real thing even when this answer needs no waiting. The rule
        // cannot see that contract, so the exemption belongs to the file, not to each stub.
        '@typescript-eslint/require-await': 'off',
        'id-length': 'off',
        // Helper callables stay arrow-bound: hoisting is worthless when the helper is read once, and the
        // arrow keeps it next to the fixture it belongs to.
        'no-restricted-syntax': [
          'error',
          {
            message: 'No inline export const in pure TS/JS modules. Export via the export { } block at the end.',
            selector: 'ExportNamedDeclaration > VariableDeclaration',
          },
        ],
        // A helper inside a `describe` body reads as part of the fixture, and the rule cannot tell it from a
        // needless nesting: it asks for a hoist to module scope, which moves the helper away from the case it
        // belongs to and makes a shared name out of a private one.
        'unicorn/consistent-function-scoping': 'off',
      },
    },
  ];

  return replaceRegisteredPlugins(configs, options.plugins ?? {});
}

/**
 * The tail layer of a stack: type-aware rules off for every file the composer reads without a project.
 * A host spreads it last, after any foreign layer, because flat config lets the final matching block win —
 * a typed rule re-enabled further down would otherwise reach a file with no parser services and take the
 * entire run down with `Error while loading rule …`. `extraGlobs` adds paths the host owns and the
 * convention does not name (a script that runs outside the `tsconfig` include, for instance).
 */
function createUntypedTailLayer(extraGlobs: string[] = []): Linter.Config {
  return { ...ts.configs.disableTypeChecked, files: [...UNTYPED_JS_GLOBS, ...UNTYPED_MD_GLOBS, ...extraGlobs] };
}

/**
 * `.gitignore` is the ignore source of truth, so a host does not restate `dist/`, `site/`, `tmp/` or
 * `node_modules/` in its own lint config: whatever Git does not track, the linter does not read. Patterns
 * resolve against the ignore file rather than the config (`gitignoreResolution`), which is what makes a
 * workspace root usable from a nested package.
 */
function gitignoreConfig(gitignorePath: string): Linter.Config {
  const { basePath, ignores, name } = includeIgnoreFile(gitignorePath, { gitignoreResolution: true });
  return { basePath, ignores, name };
}

/**
 * Swaps the instances the stack registers, block by block, so a host never ends up with two objects under
 * one plugin name: ESLint 10 throws `Cannot redefine plugin` on the merge rather than letting the later
 * block win, and one such block takes the whole configuration down — not a file, not a rule.
 *
 * Only names already bound are replaced. An unknown name is an error rather than a silent no-op: a typo in
 * an override would leave the gate linting against the registry copy, which is the one outcome the option
 * exists to avoid, and it would look like a green run.
 */
function replaceRegisteredPlugins(configs: Linter.Config[], overrides: Record<string, StackPlugin>): Linter.Config[] {
  const names = Object.keys(overrides);

  if (names.length === 0) {
    return configs;
  }

  const registered = new Set(configs.flatMap((config) => Object.keys(config.plugins ?? {})));
  const unbound = names.filter((name) => !registered.has(name));

  if (unbound.length > 0) {
    const bound = [...registered].sort().join(', ');
    throw new TypeError(`plugins: ${unbound.join(', ')} — the stack registers none of these. Bound names: ${bound}.`);
  }

  return configs.map((config) => {
    const plugins = { ...config.plugins };
    let hasSwap = false;

    for (const [name, instance] of Object.entries(overrides)) {
      if (name in plugins) {
        plugins[name] = instance;
        hasSwap = true;
      }
    }

    return hasSwap ? { ...config, plugins } : config;
  });
}

/**
 * A missing ignore file yields no block instead of throwing at config load, because a package nested in a
 * workspace owns no ignore file of its own.
 */
function resolveGitignoreConfigs(gitignore: boolean | string | undefined): Linter.Config[] {
  if (gitignore === false) {
    return [];
  }
  const gitignorePath = typeof gitignore === 'string' ? resolve(gitignore) : resolve(process.cwd(), '.gitignore');
  return existsSync(gitignorePath) ? [gitignoreConfig(gitignorePath)] : [];
}

export { createRecommendedEslintStack, createUntypedTailLayer };
