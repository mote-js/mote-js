declare module '@mote-js/stylelint-plugin' {
  import type { Config } from 'stylelint';

  export type MessagesLocale = 'en' | 'ru';

  export type CreateMoteCssStylelintConfigOptions = {
    blockPrefix?: string;
    ignoreFiles?: string[];
    messagesLocale?: MessagesLocale;
  };

  export function createMoteCssStylelintConfig(options?: CreateMoteCssStylelintConfigOptions): Config;
}
