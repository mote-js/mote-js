import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createRecommendedEslintStack, createUntypedTailLayer } from '../recommended-stack.js';

const DECLARATION_SPACING_RULE = 'code-sort/declaration-spacing';
const MODULE_ORDER_RULE = 'code-sort/module-order';

/** Блок, привнесённый из игнор-файла: `basePath` есть только у него — ни один слой стека его не задаёт. */
function findGitignoreBlock(configs: ReturnType<typeof createRecommendedEslintStack>) {
  return configs.find((entry) => entry.basePath !== undefined);
}

/** Блоки, где стек зарегистрировал имя: их может быть несколько, и подмена обязана дойти до каждого. */
function findPluginBlocks(configs: ReturnType<typeof createRecommendedEslintStack>, pluginName: string) {
  return configs.filter((entry) => entry.plugins?.[pluginName] !== undefined);
}

function findRulesBlock(configs: ReturnType<typeof createRecommendedEslintStack>, ruleId: string) {
  // В flat config побеждает последний блок: правило встречается и в hygiene-слое (сырая severity),
  // и в слое порядка (полные опции) — смотрим на последний.
  const blocks = configs.filter((entry) => entry.rules?.[ruleId] !== undefined);
  return blocks.at(-1)?.rules ?? {};
}

describe('createRecommendedEslintStack — ordering layer', () => {
  it('регистрирует code-sort-плагин сортировщика', () => {
    const configs = createRecommendedEslintStack();
    expect(configs.some((entry) => entry.plugins?.['code-sort'] !== undefined)).toBe(true);
  });

  it('мержит values и locale в опции code-sort/module-order', () => {
    const configs = createRecommendedEslintStack({
      messagesLocale: 'ru',
      rules: { [MODULE_ORDER_RULE]: 'error' },
      values: { moduleRanks: 'upper-camel-export' },
    });
    expect(findRulesBlock(configs, MODULE_ORDER_RULE)[MODULE_ORDER_RULE]).toEqual([
      'error',
      {
        isExecutableAfterFunctions: true,
        isFactoryRankedBeforeDerivedCamelCase: true,
        messagesLocale: 'ru',
        moduleRanks: 'upper-camel-export',
      },
    ]);
  });

  it('передаёт locale в code-sort/declaration-spacing', () => {
    const configs = createRecommendedEslintStack({
      messagesLocale: 'ru',
      rules: { [DECLARATION_SPACING_RULE]: 'error' },
    });
    expect(findRulesBlock(configs, DECLARATION_SPACING_RULE)[DECLARATION_SPACING_RULE]).toEqual([
      'error',
      { messagesLocale: 'ru' },
    ]);
  });

  it('включает оба правила порядка по умолчанию, без host-`rules`', () => {
    const configs = createRecommendedEslintStack();
    const rulesBlock = findRulesBlock(configs, MODULE_ORDER_RULE);
    expect(rulesBlock[MODULE_ORDER_RULE]).toEqual(['error', expect.objectContaining({ messagesLocale: 'en' })]);
    expect(rulesBlock[DECLARATION_SPACING_RULE]).toEqual(['error', { messagesLocale: 'en' }]);
    // Канон включён — конкурирующие сортировки perfectionist снимает в том же блоке.
    expect(rulesBlock['perfectionist/sort-modules']).toBe('off');
  });

  it('хост переопределяет дефолт своей severity или снятием правила', () => {
    const configs = createRecommendedEslintStack({
      rules: { [DECLARATION_SPACING_RULE]: 'off', [MODULE_ORDER_RULE]: 'warn' },
    });
    const rulesBlock = findRulesBlock(configs, MODULE_ORDER_RULE);
    expect(rulesBlock[MODULE_ORDER_RULE]).toEqual(['warn', expect.any(Object)]);
    expect(rulesBlock[DECLARATION_SPACING_RULE]).toBe('off');
  });

  it('выключает perfectionist-конфликты, когда module-order включён', () => {
    const configs = createRecommendedEslintStack({
      rules: { [MODULE_ORDER_RULE]: 'error' },
    });
    const rulesBlock = findRulesBlock(configs, MODULE_ORDER_RULE);
    expect(rulesBlock['perfectionist/sort-modules']).toBe('off');
    expect(rulesBlock['perfectionist/sort-variable-declarations']).toBe('off');
    expect(rulesBlock['perfectionist/sort-exports']).toBe('off');
  });

  it('не трогает опции выключенного правила', () => {
    const configs = createRecommendedEslintStack({
      rules: { [MODULE_ORDER_RULE]: 'off' },
    });
    expect(findRulesBlock(configs, MODULE_ORDER_RULE)[MODULE_ORDER_RULE]).toBe('off');
  });

  it('пробрасывает isThrowGuardLazyConstEnabled в опции правила, которое включил стек', () => {
    const configs = createRecommendedEslintStack({
      rules: { [MODULE_ORDER_RULE]: 'error' },
      values: { isThrowGuardLazyConstEnabled: true },
    });
    expect(findRulesBlock(configs, MODULE_ORDER_RULE)[MODULE_ORDER_RULE]).toEqual([
      'error',
      expect.objectContaining({ isThrowGuardLazyConstEnabled: true }),
    ]);
  });

  it('не оставляет ключ isThrowGuardLazyConstEnabled в опциях, когда флаг не выбран', () => {
    const configs = createRecommendedEslintStack({
      rules: { [MODULE_ORDER_RULE]: 'error' },
    });
    const [, options] = findRulesBlock(configs, MODULE_ORDER_RULE)[MODULE_ORDER_RULE] as [
      unknown,
      Record<string, unknown>,
    ];
    expect(options).not.toHaveProperty('isThrowGuardLazyConstEnabled');
  });
});

describe('createRecommendedEslintStack — template layer', () => {
  it('включает template-правила регистра и булева краткого формы с template-парсером на **/*.html', () => {
    const configs = createRecommendedEslintStack();
    const templateBlock = configs.find((entry) => entry.rules?.['mote/template-boolean-shorthand'] !== undefined);
    expect(templateBlock?.rules?.['mote/template-attribute-case']).toBe('error');
    expect(templateBlock?.rules?.['mote/template-boolean-shorthand']).toBe('error');
    expect(templateBlock?.files).toContain('**/*.html');
    expect(templateBlock?.languageOptions?.parser).toBeDefined();
  });

  it('хост выключает template-слой явным флагом', () => {
    const configs = createRecommendedEslintStack({
      capabilities: { hasTemplateAttributeRules: false },
    });
    expect(configs.some((entry) => entry.rules?.['mote/template-boolean-shorthand'] !== undefined)).toBe(false);
  });

  it('сохраняет template- и hygiene-дефолты при host-перекрытии capabilities', () => {
    const configs = createRecommendedEslintStack({
      capabilities: { hygiene: 'recommended' },
    });
    expect(configs.some((entry) => entry.rules?.['mote/template-boolean-shorthand'] !== undefined)).toBe(true);
    expect(configs.some((entry) => entry.rules?.['mote/void-requires-catch'] !== undefined)).toBe(true);
  });
});

describe('createRecommendedEslintStack — exemption for documentation fences', () => {
  // The default-export ban is a rule id of its own, not a selector inside `no-restricted-syntax`, so the block
  // that exempts a sample from the module-export canon has to name it too — otherwise a README documenting
  // `export default [ ]` turns red in the very package that tells the consumer to write that shape.
  it('switches both halves of the module-export canon off for a fence', () => {
    const configs = createRecommendedEslintStack();
    const fenceBlock = configs.find((entry) => entry.files?.includes('**/*.md/*.js'));
    expect(fenceBlock?.rules?.['mote/no-default-export']).toBe('off');
    expect(fenceBlock?.rules?.['no-restricted-syntax']).toBe('off');
  });
});

describe('createRecommendedEslintStack — untyped tail layer', () => {
  // Тип-правило на файле без `projectService` валит весь прогон ESLint, а не одну проверку: слой, который
  // включил такое правило без `files`, обязан найти ниже ответный `off`. Хвостовой слой и есть тот ответ, и
  // список глобов принадлежит стеку — иначе хост переписывает его руками и разъезжается с тип-слоем.
  const findTypedBlock = (configs: ReturnType<typeof createRecommendedEslintStack>) =>
    configs.find(
      (entry) =>
        (entry.languageOptions?.parserOptions as undefined | { projectService?: boolean })?.projectService === true,
    );

  it('снимает тип-правила на каждом глобе, который тип-слой вычёркивает из projectService', () => {
    const typedIgnores = findTypedBlock(createRecommendedEslintStack())?.ignores ?? [];
    const tailFiles = createUntypedTailLayer().files ?? [];
    expect(tailFiles).toEqual(expect.arrayContaining(typedIgnores));
  });

  it('глушит @typescript-eslint/only-throw-error на config-файле, на **/*.d.ts и на фенсе', () => {
    const tail = createUntypedTailLayer();
    expect(tail.files).toContain('**/*.config.js');
    expect(tail.files).toContain('**/*.d.ts');
    // `README.md/0_0.js` — виртуальный путь, которого ни один проект не резолвит.
    expect(tail.files).toContain('**/*.md/**');
    expect(tail.rules?.['@typescript-eslint/only-throw-error']).toBe('off');
  });

  it('extraGlobs дополняют список, не затирая канонический', () => {
    const tail = createUntypedTailLayer(['**/scripts/**/*.mjs']);
    expect(tail.files).toEqual(expect.arrayContaining(['**/*.config.js', '**/scripts/**/*.mjs']));
  });

  it('стек заканчивается слоем, где only-throw-error выключен, — чужие слои хост кладёт поверх него', () => {
    const configs = createRecommendedEslintStack();
    const last = configs.findLast((entry) => entry.rules?.['@typescript-eslint/only-throw-error'] !== undefined);
    expect(last?.rules?.['@typescript-eslint/only-throw-error']).toBe('off');
    expect(last?.files).toContain('**/*.config.js');
  });
});

describe('createRecommendedEslintStack — чтение игнор-файла', () => {
  let root = '';

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'conventions-gitignore-'));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(root, { force: true, recursive: true });
  });

  /** Пишет файл во временную папку и возвращает его путь. */
  const stage = (name: string, body: string): string => {
    const filePath = path.join(root, name);
    fs.writeFileSync(filePath, body);
    return filePath;
  };

  // Стек резолвит игнор-файл от `process.cwd()`, поэтому каждый кейс подменяет cwd временной папкой:
  // иначе проверка зависела бы от того, есть ли `.gitignore` там, где запущен vitest.
  it('по умолчанию читает .gitignore рабочей директории и ставит его блок первым', () => {
    stage('.gitignore', 'build/\ndist/\n\n# комментарий\ntmp/\n');
    vi.spyOn(process, 'cwd').mockReturnValue(root);
    const configs = createRecommendedEslintStack();
    expect(configs[0]).toEqual({
      basePath: root,
      ignores: ['**/build/', '**/dist/', '**/tmp/'],
      name: 'Imported .gitignore patterns',
    });
  });

  it('строка в опции задаёт свой игнор-файл вместо cwd', () => {
    const nested = path.join(root, 'nested');
    fs.mkdirSync(nested);
    stage('nested/.gitignore', 'logs/\n');
    vi.spyOn(process, 'cwd').mockReturnValue(root);
    const configs = createRecommendedEslintStack({ gitignore: path.join(nested, '.gitignore') });
    expect(findGitignoreBlock(configs)).toEqual({
      basePath: nested,
      ignores: ['**/logs/'],
      name: 'Imported .gitignore patterns',
    });
  });

  it('gitignore: false не привносит блок, даже когда файл есть', () => {
    stage('.gitignore', 'build/\n');
    vi.spyOn(process, 'cwd').mockReturnValue(root);
    expect(findGitignoreBlock(createRecommendedEslintStack({ gitignore: false }))).toBeUndefined();
  });

  it('отсутствующий .gitignore не ломает конфиг', () => {
    vi.spyOn(process, 'cwd').mockReturnValue(root);
    expect(findGitignoreBlock(createRecommendedEslintStack())).toBeUndefined();
  });

  // Минифицированный файл — машинописный вывод, который Git как раз отслеживает, так что вычеркнуть его
  // игнор-файл не может; паттерн принадлежит стеку и не зависит от слоя `.gitignore`.
  it('минифицированные ассеты вычёркивает сам стек — и при gitignore: false', () => {
    vi.spyOn(process, 'cwd').mockReturnValue(root);
    const findMinBlock = (configs: ReturnType<typeof createRecommendedEslintStack>) =>
      configs.find((entry) => entry.ignores?.includes('**/*.min.*'));

    expect(findMinBlock(createRecommendedEslintStack())).toEqual({ ignores: ['**/*.min.*'] });
    expect(findMinBlock(createRecommendedEslintStack({ gitignore: false }))).toEqual({ ignores: ['**/*.min.*'] });
  });
});

describe('createRecommendedEslintStack — plugin instances handed by the host', () => {
  // Репозиторий, который разрабатывает плагин, обязан линтить себя своим деревом, но вторым блоком
  // экземпляра не добавить: ESLint 10 сверяет `plugins` по идентичности ссылки и падает на всей
  // конфигурации, а не на одном файле.
  it('подменяет экземпляр во всех блоках, где имя зарегистрировано', () => {
    const standIn = { rules: {} };
    const configs = createRecommendedEslintStack({ plugins: { 'code-sort': standIn } });
    const blocks = findPluginBlocks(configs, 'code-sort');
    expect(blocks.length).toBeGreaterThan(0);

    for (const block of blocks) {
      expect(block.plugins?.['code-sort']).toBe(standIn);
    }
  });

  it('не трогает экземпляры прочих плагинов', () => {
    const standIn = { rules: {} };
    const readUnicorn = (configs: ReturnType<typeof createRecommendedEslintStack>) =>
      findPluginBlocks(configs, 'unicorn').at(-1)?.plugins?.unicorn;

    expect(readUnicorn(createRecommendedEslintStack({ plugins: { 'code-sort': standIn } }))).toBe(
      readUnicorn(createRecommendedEslintStack()),
    );
  });

  it('бросает на имени, которого стек не регистрирует', () => {
    // Молчаливый пропуск оставил бы гейт линять реестровую копию — ровно тот исход, ради которого опция.
    expect(() => createRecommendedEslintStack({ plugins: { 'no-such-plugin': { rules: {} } } })).toThrow(TypeError);
  });
});
