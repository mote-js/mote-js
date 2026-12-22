import { describe, expect, it } from 'vitest';

import { NANO_STAGED_PRESET } from '../src/nanostaged/index.js';

const BIOME = 'biome check --write';
const STYLELINT = 'stylelint --fix';

describe('NANO_STAGED_PRESET', () => {
  it('не зовёт stylelint на скриптовых глобах — он парсит только CSS и падает на синтаксисе скриптов', () => {
    for (const [glob, commands] of Object.entries(NANO_STAGED_PRESET)) {
      if (glob.includes('css')) {
        continue;
      }
      expect(commands).not.toContain(STYLELINT);
    }
  });

  it('ставит stylelint на CSS-глоб и biome на каждый глоб', () => {
    expect(NANO_STAGED_PRESET['*.css']).toContain(STYLELINT);
    for (const commands of Object.values(NANO_STAGED_PRESET)) {
      expect(commands).toContain(BIOME);
    }
  });
});
