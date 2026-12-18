import { type ESLint, Linter, type Linter as LinterTypes } from 'eslint';
import { describe, expect, it } from 'vitest';

import { moteSortPlugin, ORDER_MESSAGES } from '../src/index.js';

const SOURCE = ['const zeta = 1;', '', 'const alpha = 2;'].join('\n');

const plugin = { 'mote-sort': moteSortPlugin as ESLint.Plugin };

function lint(ruleOptions: LinterTypes.RuleEntry, settings?: Record<string, unknown>): LinterTypes.LintMessage[] {
  return new Linter().verify(
    SOURCE,
    [
      {
        files: ['**/*.ts'],
        plugins: plugin,
        rules: { 'mote-sort/module-order': ruleOptions },
        ...(settings ? { settings } : {}),
      },
    ],
    'Probe.ts',
  );
}

describe('order report texts', () => {
  it('hosts both rules under the engine namespace', () => {
    expect(Object.keys(moteSortPlugin.rules).sort()).toEqual(['declaration-spacing', 'module-order']);
  });

  it('reports English by default through a message id', () => {
    const [report] = lint(['error']);
    expect(report?.messageId).toBe('alphabet');
    expect(report?.message).toContain('should come before');
  });

  it('switches to Russian through the rule option', () => {
    const [report] = lint(['error', { messagesLocale: 'ru' }]);
    expect(report?.message).toContain('должен идти раньше');
  });

  it('ignores a locale placed in settings', () => {
    const [report] = lint(['error'], { conventions: { messagesLocale: 'ru' } });
    expect(report?.message).toContain('should come before');
    expect(report?.messageId).toBe('alphabet');
  });

  it('rejects an option the rule does not declare', () => {
    expect(() => lint(['error', { spacing: 'ladder-strict' }])).toThrow(/spacing/u);
  });

  it('keeps the shipped default table free of Cyrillic', () => {
    for (const text of Object.values(ORDER_MESSAGES)) {
      expect(text).not.toMatch(/[\u0400-\u04FF]/u);
    }
  });
});
