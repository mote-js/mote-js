const spacingMeta = {
  alphabet: '«{{name}}» should come before «{{prevName}}» within «{{part}}» (alphabetical, no dependencies).',
  blankLine: '«{{name}}»: separate multiline declarations with one blank line.',
  blankLineAfterImport: '«{{name}}»: one blank line is required after the import block.',
  commentTight: '«{{name}}»: JSDoc must sit flush with the declaration — remove the blank line after it.',
  dependency: '«{{name}}» uses «{{used}}» declared below — place dependents after dependencies.',
  partOrder: '«{{name}}» («{{part}}») cannot follow «{{prevName}}» («{{prevPart}}»).',
  subOrder: '«{{name}}» should come before «{{prevName}}» within «{{part}}».',
} as const;

type SpacingMessageKey = keyof typeof spacingMeta;

function formatEn(key: SpacingMessageKey, data: Record<string, string>): string {
  const template = spacingMeta[key];
  return template.replaceAll(/\{\{(\w+)\}\}/gu, (_match, name: string) => data[name] ?? '');
}

export type { SpacingMessageKey };
export { formatEn, spacingMeta };
