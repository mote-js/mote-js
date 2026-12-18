import { describe, expect, it } from 'vitest';

import { composeAgents } from '../src/cli/helpers/agents-doc.js';

describe('composeAgents', () => {
  it('открывает документ заголовком, под которым идёт контракт пакета', () => {
    expect(composeAgents('## CORE-RULES', null)).toBe('# AGENTS\n\n## CORE-RULES\n');
  });

  it('склеивает контракт и локальные правила одной пустой строкой', () => {
    expect(composeAgents('## Contract\n\n', '## Host\n')).toBe('# AGENTS\n\n## Contract\n\n## Host\n');
  });

  it('срезает хвостовые переводы строк обоих тел', () => {
    const merged = composeAgents('a\n\n\n\n', 'b\n\n');
    expect(merged).toBe('# AGENTS\n\na\n\nb\n');
  });

  it('не добавляет разделитель, когда локального файла нет', () => {
    expect(composeAgents('a', null)).not.toContain('a\n\n');
  });

  it('пишет пустое локальное тело как есть, не выдумывая текста', () => {
    expect(composeAgents('a', '')).toBe('# AGENTS\n\na\n\n\n');
  });
});
