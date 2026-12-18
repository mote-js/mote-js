export type StylelintMessages = {
  blockAsElement: (blockClassName: string, elementClassName: string) => string;
  blockMismatch: (blockClassName: string, expectedSlug: string) => string;
  emptyFallback: (variableName: string) => string;
  forbiddenDeclaration: (variableName: string) => string;
  foreignBlockSelector: (className: string, blockRoot: string) => string;
  malformedEntry: (rawLine: string) => string;
  misplacedCssdoc: (blockClassName: string) => string;
  missingDescription: (variableName: string) => string;
  missingDocumentation: (variableNames: string[], blockClassName: string) => string;
  nestedGlobalAttributeSelector: (selector: string) => string;
  noPxUnits: () => string;
  platformBlockInVendor: (className: string) => string;
  singleBlockMismatch: (blockClassName: string, expectedSlug: string) => string;
  unbalancedFallback: (variableName: string) => string;
  unusedEntry: (variableName: string) => string;
  vendorBlockInPlatform: (className: string) => string;
};

const stylelintMessagesEn = {
  blockAsElement(blockClassName, elementClassName) {
    return `Block ".${blockClassName}" and its element ".${elementClassName}" must not appear on the same node — use ".${blockClassName}" alone or nest ".${elementClassName}" under a separate block root.`;
  },
  blockMismatch(blockClassName, expectedSlug) {
    return `Block ".${blockClassName}" does not match the expected component slug "${expectedSlug}".`;
  },
  emptyFallback(variableName) {
    return `@cssprop "${variableName}" has an empty fallback in square brackets.`;
  },
  forbiddenDeclaration(variableName) {
    return `Unexpected declaration of the block custom property "${variableName}" — consume it via var("${variableName}", <fallback>) instead.`;
  },
  foreignBlockSelector(className, blockRoot) {
    return `Selector references foreign block ".${className}" (root ".${blockRoot}") — style only blocks defined in this file; customize children via CSS custom properties cascade instead.`;
  },
  malformedEntry(rawLine) {
    return `Malformed @cssprop entry — expected "@cssprop [{<type>}] --block-property — description [fallback]", got "${rawLine}".`;
  },
  misplacedCssdoc(blockClassName) {
    return `@cssprop entries must live in a single cssdoc block directly above the base selector ".${blockClassName}".`;
  },
  missingDescription(variableName) {
    return `@cssprop "${variableName}" is missing a description after the em dash.`;
  },
  missingDocumentation(variableNames, blockClassName) {
    return `Missing cssdoc documentation for ${variableNames.join(', ')} — add @cssprop entries directly above ".${blockClassName}".`;
  },
  nestedGlobalAttributeSelector(selector) {
    return `Do not nest bare "${selector}" inside ":global(...)" — use "&:global([attr])" or ":global(.block[attr])" instead; nesting a bare attribute selector under ":global()" produces a fragile, reversed-order selector.`;
  },
  noPxUnits() {
    return 'Use rem for scalable sizes; px is allowed for html font-size, breakpoints, 1px hairlines, and 999px pill radius.';
  },
  platformBlockInVendor(className) {
    return `Platform block ".${className}" must not appear in vendor styles — vendor UI is themed only via platform CSS custom properties.`;
  },
  singleBlockMismatch(blockClassName, expectedSlug) {
    return `Single block ".${blockClassName}" must exactly match component slug "${expectedSlug}".`;
  },
  unbalancedFallback(variableName) {
    return `@cssprop "${variableName}" has unbalanced square brackets in its description.`;
  },
  unusedEntry(variableName) {
    return `@cssprop "${variableName}" is never used within the block — remove the entry or restore its usage.`;
  },
  vendorBlockInPlatform(className) {
    return `Vendor block ".${className}" must not appear in platform component styles — integrate vendor UI via CSS custom properties instead.`;
  },
} satisfies StylelintMessages;

export { stylelintMessagesEn };
