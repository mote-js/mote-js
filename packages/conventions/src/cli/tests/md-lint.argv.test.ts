import { describe, expect, it } from 'vitest';

import { buildMarkdownArgv } from '../md-lint.js';

describe('buildMarkdownArgv — scoped run', () => {
  it('без явных путей берёт всё дерево тем же глобом, что и `conventions lint`', () => {
    expect(buildMarkdownArgv({ extraArgs: [], files: [] })[0]).toBe('**/*.md');
  });

  it('явные пути заменяют древовидный глоб — `--fix` в хуке не трогает файлы вне коммита', () => {
    const argv = buildMarkdownArgv({ extraArgs: ['--fix'], files: ['a.md', 'b.md'] });

    expect(argv).toContain('a.md');
    expect(argv).toContain('b.md');
    expect(argv).not.toContain('**/*.md');
  });

  it('держит базлайн при путях: у `--config` остаётся значение, флаги идут последними', () => {
    // Голый `markdownlint-cli2` берёт правила по умолчанию и роняет собственные длинные строки репы,
    // поэтому конфиг — обязательная часть argv, а не то, что теряется вместе с древовидным глобом.
    const argv = buildMarkdownArgv({ extraArgs: ['--fix'], files: ['a.md'] });
    const configAt = argv.indexOf('--config');

    expect(configAt).toBeGreaterThan(-1);
    expect(argv[configAt + 1]).toContain('markdownlint.jsonc');
    expect(argv.at(-1)).toBe('--fix');
  });

  it('сохраняет исключения базлайна, чтобы фрагменты вроде agents/RULES.md не всплывали в хуке', () => {
    const argv = buildMarkdownArgv({ extraArgs: [], files: ['agents/RULES.md'] });

    expect(argv).toContain('#node_modules');
    expect(argv.filter((entry) => entry.startsWith('#')).length).toBeGreaterThan(2);
  });
});
