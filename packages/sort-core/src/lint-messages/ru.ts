const spacingMeta = {
  alphabet: '«{{name}}» должен идти раньше «{{prevName}}» внутри части «{{part}}» (алфавит, зависимостей нет).',
  blankLine: '«{{name}}»: многострочную декларацию отделяют от предыдущей одной пустой строкой.',
  blankLineAfterImport: '«{{name}}»: после блока импортов обязательна одна пустая строка.',
  commentTight:
    '«{{name}}»: JSDoc-комментарий сверху ставится впритык к декларации — уберите пустую строку после него.',
  dependency: '«{{name}}» использует «{{used}}», объявленный ниже — зависимый ставьте под зависимость.',
  partOrder: '«{{name}}» (часть «{{part}}») не может идти после «{{prevName}}» (часть «{{prevPart}}»).',
  subOrder: '«{{name}}» должен идти раньше «{{prevName}}» внутри части «{{part}}».',
} as const;

type SpacingMessageKey = keyof typeof spacingMeta;

function formatRu(key: SpacingMessageKey, data: Record<string, string>): string {
  const template = spacingMeta[key];
  return template.replaceAll(/\{\{(\w+)\}\}/gu, (_match, name: string) => data[name] ?? '');
}

export type { SpacingMessageKey };
export { formatRu, spacingMeta };
