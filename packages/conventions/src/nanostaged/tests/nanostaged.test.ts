import { describe, expect, it } from 'vitest';

import { NANO_STAGED_PRESET } from '../index.js';

const BIOME = 'biome check --write --no-errors-on-unmatched';

/** Глобы, где формат принадлежит Biome: markdown ведёт Markdownlint, у биома `markdown.formatter` выключен. */
const BIOME_GLOBS: (keyof typeof NANO_STAGED_PRESET)[] = [
  '*.css',
  '*.html',
  '*.{js,mjs,ts}',
  '*.{json,jsonc}',
  '*.{yml,yaml}',
];

const MD_LINT = 'conventions md-lint --fix';
const STYLELINT = 'stylelint --fix';

describe('NANO_STAGED_PRESET', () => {
  it('не зовёт stylelint на глобах вне CSS — он парсит только CSS и падает на синтаксисе скриптов', () => {
    for (const [glob, commands] of Object.entries(NANO_STAGED_PRESET)) {
      if (glob.includes('css')) {
        continue;
      }

      expect(commands).not.toContain(STYLELINT);
    }
  });

  it('ставит stylelint на CSS-глоб, biome — на каждый его глоб, markdown — только markdownlint', () => {
    expect(NANO_STAGED_PRESET['*.css']).toContain(STYLELINT);

    for (const glob of BIOME_GLOBS) {
      expect(NANO_STAGED_PRESET[glob]).toContain(BIOME);
    }

    expect(NANO_STAGED_PRESET['*.md']).toEqual([MD_LINT]);
  });

  it('несёт --no-errors-on-unmatched на каждой biome-команде', () => {
    // Biome сам пропускает лок-файлы и отвечает ошибкой, когда из переданных путей не обработан ни один, —
    // без флага коммит одного `package-lock.json` блокировался бы на файле, который стек не читает намеренно.
    const biomeCommands = Object.values(NANO_STAGED_PRESET)
      .flat()
      .filter((command) => command.startsWith('biome'));
    expect(biomeCommands).toHaveLength(BIOME_GLOBS.length);

    for (const command of biomeCommands) {
      expect(command).toContain('--no-errors-on-unmatched');
    }
  });

  it('ведёт markdown через субкоманду, а не голым `markdownlint-cli2`', () => {
    // Голый вызов берёт правила по умолчанию: MD013 активен, и собственные длинные строки README падали бы
    // на каждом коммите. Базлайн с `--config` и `ignores` живёт только в `conventions md-lint`.
    for (const commands of Object.values(NANO_STAGED_PRESET)) {
      expect(commands.join(' ')).not.toContain('markdownlint-cli2');
    }

    expect(NANO_STAGED_PRESET['*.md']).toEqual([MD_LINT]);
  });

  it('покрывает ровно те виды файлов, которые читает `conventions lint`', () => {
    expect(Object.keys(NANO_STAGED_PRESET).sort()).toEqual([...BIOME_GLOBS, '*.md'].sort());
  });
});
