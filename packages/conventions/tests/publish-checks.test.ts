import { describe, expect, it } from 'vitest';

import { isRegistrySpec, isVersionAhead } from '../src/cli/helpers/publish-checks.js';

describe('publish-checks — гейты publish-предпросмотра', () => {
  it('пускает реестровые спеки: пины, диапазоны, компараторы, звёздочку', () => {
    expect(isRegistrySpec('0.4.0')).toBe(true);
    expect(isRegistrySpec('^1.2.3')).toBe(true);
    expect(isRegistrySpec('~2.6.0')).toBe(true);
    expect(isRegistrySpec('>=8.0.0 <9')).toBe(true);
    expect(isRegistrySpec('*')).toBe(true);
  });

  it('отказывает локальным путям', () => {
    expect(isRegistrySpec('link:../sort-core')).toBe(false);
    expect(isRegistrySpec('file:./vendor')).toBe(false);
    expect(isRegistrySpec('workspace:^')).toBe(false);
  });

  it('сравнение версий строгое и по убыванию разрядов', () => {
    expect(isVersionAhead('0.4.0', '0.3.0')).toBe(true);
    expect(isVersionAhead('1.0.0', '0.9.9')).toBe(true);
    expect(isVersionAhead('0.4.0', '0.4.0')).toBe(false);
    expect(isVersionAhead('0.3.0', '0.4.0')).toBe(false);
  });

  it('пропущенный разряд — ноль, неопубликованный пакет — 0.0.0', () => {
    expect(isVersionAhead('1.2', '1.1.9')).toBe(true);
    expect(isVersionAhead('0.1.0', '0.0.0')).toBe(true);
  });
});
