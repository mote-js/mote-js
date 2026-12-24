/** Front matter of the generated GitHub Pages site. */
type PagesFrontMatter = {
  description: string;
  theme: string;
  title: string;
};

/**
 * Renders the Jekyll front matter, one key per line, with a trailing newline so the file ends the way the
 * block is embedded into `index.md`.
 * @param fields Values written into the block.
 * @returns The front matter body.
 */
function renderFrontMatter({ description, theme, title }: PagesFrontMatter): string {
  return `title: ${yamlScalar(title)}\ndescription: ${yamlScalar(description)}\ntheme: ${theme}\n`;
}

/**
 * Quotes a YAML scalar when the bare form would parse as something else: `description: rules: plain TS` is a
 * mapping error, and an indicator as the first character changes the node kind. JSON quoting is a subset of the
 * YAML double-quoted style, so the escaped form stays valid YAML.
 * @param value Scalar to render.
 * @returns The value, quoted when it cannot stand bare.
 */
function yamlScalar(value: string): string {
  const hasIndicatorPrefix = /^[\s>|@`'"%&*!?[{_-]/u.test(value);
  const isQuoteNeeded = value === '' || hasIndicatorPrefix || /\s$/u.test(value) || /:(\s|$)/u.test(value);

  return isQuoteNeeded ? JSON.stringify(value) : value;
}

export type { PagesFrontMatter };
export { renderFrontMatter, yamlScalar };
