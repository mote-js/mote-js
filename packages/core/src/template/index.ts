/**
 * The template module: `.html` source to an AST the rest of the framework can work with.
 *
 * Parsing, interpolation scanning and the HTML tables live here rather than in `src/vite`, because
 * both sides of the framework read them: the plugin uses them to report diagnostics at build time,
 * the renderer uses them to produce instructions at run time. The module graph stays one-way
 * (`signals → template → renderer / router → vite`), so nothing in here imports the plugin.
 *
 * `parseTemplate` is the entry; everything else is either a helper for a consumer of the AST or the
 * data the rules of 2.11 are built on.
 */

export {
  extractInterpolations,
  hasInterpolation,
  parseSignalPath,
  readSingleExpression,
  unescapeBraces,
} from './extract.js';
export {
  BOOLEAN_ATTRIBUTES,
  DOM_ATTRIBUTES,
  FOREIGN_TAGS,
  isCustomElementName,
  isKnownDomAttribute,
  NATIVE_TAGS,
  RAW_TEXT_TAGS,
  VOID_TAGS,
} from './html-data.js';
export {
  collectExpressions,
  eventAttributes,
  formatDiagnostic,
  isTwoWayBinding,
  KNOWN_DIRECTIVES,
  parseForValue,
  parseTemplate,
  readDirectiveExpression,
} from './parse.js';

export type { Interpolation, InterpolationIssue, InterpolationResult } from './extract.js';
export type {
  ExpressionRef,
  ExpressionRole,
  ForBinding,
  ForDirective,
  KnownDirective,
  ParsedTemplate,
  ParseOptions,
  TemplateAttribute,
  TemplateComment,
  TemplateDeclaration,
  TemplateDiagnostic,
  TemplateDirectives,
  TemplateElement,
  TemplateNode,
  TemplateText,
} from './parse.js';
