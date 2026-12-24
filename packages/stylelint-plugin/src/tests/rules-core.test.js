import { fileURLToPath } from 'node:url';
import stylelint from 'stylelint';
import { describe, expect, it } from 'vitest';

const pluginPath = fileURLToPath(new URL('../../dist/index.js', import.meta.url));

describe('@mote-js/stylelint-plugin', () => {
  it('запрещает объявление собственной переменной блока на селекторе', async () => {
    const { results } = await stylelint.lint({
      code: `
				.dialog {
					--dialog-gap: 1rem;
				}
			`,
      codeFilename: 'src/components/dialog/index.css',
      config: {
        plugins: [pluginPath],
        rules: {
          'mote-css/no-block-var-declarations': true,
        },
      },
    });

    const warnings = results[0]?.warnings ?? [];
    expect(warnings).toHaveLength(1);
    expect(warnings[0]?.rule).toBe('mote-css/no-block-var-declarations');
  });

  it('messagesLocale ru меняет текст нарушения', async () => {
    const { results } = await stylelint.lint({
      code: `
				.dialog {
					--dialog-gap: 1rem;
				}
			`,
      codeFilename: 'src/components/dialog/index.css',
      config: {
        plugins: [pluginPath],
        rules: {
          'mote-css/no-block-var-declarations': [true, { messagesLocale: 'ru' }],
        },
      },
    });

    const warnings = results[0]?.warnings ?? [];
    expect(warnings).toHaveLength(1);
    expect(warnings[0]?.text).toContain('Неожиданное объявление');
  });

  it('no-px-units пропускает hairline 1px и pill 999px, ловит другие px', async () => {
    const { results } = await stylelint.lint({
      code: `
				.card {
					border: 1px solid var(--line);
					border-radius: 999px;
				}
				.bar {
					border-inline-start: 3px solid var(--accent);
					font-size: 16px;
				}
			`,
      codeFilename: 'src/components/card/index.css',
      config: {
        plugins: [pluginPath],
        rules: {
          'mote-css/no-px-units': true,
        },
      },
    });

    const warnings = results[0]?.warnings ?? [];
    // Ожидаем ровно два нарушения: 3px на border-inline-start и 16px на font-size.
    expect(warnings).toHaveLength(2);
    for (const warning of warnings) {
      expect(warning.rule).toBe('mote-css/no-px-units');
    }
  });
});
