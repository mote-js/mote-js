import { createRecommendedEslintStack } from './recommended-stack.js';

import type { Linter } from 'eslint';

type StackOptions = Parameters<typeof createRecommendedEslintStack>[0];

export function createRecommendedEslintConfig(options: StackOptions = {}): Linter.Config[] {
  return createRecommendedEslintStack(options);
}

export { createRecommendedEslintStack, createRecommendedEslintStack as createConventionsStack };
