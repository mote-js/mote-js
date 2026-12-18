import { createMoteCssStylelintConfig } from '@mote-js/stylelint-plugin';

import type { Config } from 'stylelint';

type StylelintFactoryOptions = Parameters<typeof createMoteCssStylelintConfig>[0];

export function createToolingStylelintConfig(options: StylelintFactoryOptions = {}): Config {
  return createMoteCssStylelintConfig(options);
}

export { createToolingStylelintConfig as createStylelintConfig };
