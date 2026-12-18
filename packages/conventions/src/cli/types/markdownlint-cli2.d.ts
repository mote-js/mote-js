/**
 * `markdownlint-cli2` ships JavaScript with JSDoc types only, so the package publishes no
 * declarations. This file covers the programmatic entry the conventions CLI calls and nothing more;
 * it lives under `src/cli`, which `tsconfig.build.json` excludes, so it never reaches consumers.
 * Shapes follow the `Parameters` typedef in `markdownlint-cli2.mjs`.
 */
declare module 'markdownlint-cli2' {
  export type MarkdownlintLogger = (message: string) => void;

  export type MarkdownlintMainParameters = {
    argv?: string[];
    directory?: string;
    logError?: MarkdownlintLogger;
    logMessage?: MarkdownlintLogger;
    optionsDefault?: Record<string, unknown>;
  };

  /**
   * Runs a lint (or fix) pass and resolves to the exit code: 1 when errors were reported.
   */
  export function main(params: MarkdownlintMainParameters): Promise<number>;
}

/**
 * The JSONC parser markdownlint-cli2 itself uses, exposed as a subpath export. Reading a shipped
 * options file through it keeps the wrapper on the same dialect the tool parses.
 */
declare module 'markdownlint-cli2/parsers/jsonc' {
  const jsoncParse: (text: string) => unknown;

  export default jsoncParse;
}
