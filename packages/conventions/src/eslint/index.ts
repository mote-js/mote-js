import { createRecommendedEslintStack, createUntypedTailLayer } from './recommended-stack.js';

import type { Linter } from 'eslint';

type StackOptions = Parameters<typeof createRecommendedEslintStack>[0];

export function createRecommendedEslintConfig(options: StackOptions = {}): Linter.Config[] {
  return createRecommendedEslintStack(options);
}

export type { MoteLintValues } from './mote-lint-values.js';
export { createRecommendedEslintStack, createRecommendedEslintStack as createConventionsStack, createUntypedTailLayer };
