import type { StylelintMessages } from './en.js';

const stylelintMessagesRu = {
  blockAsElement(blockClassName, elementClassName) {
    return `Блок ".${blockClassName}" и его элемент ".${elementClassName}" не должны быть на одном узле — используйте только ".${blockClassName}" или вложите ".${elementClassName}" под отдельный корень блока.`;
  },
  blockMismatch(blockClassName, expectedSlug) {
    return `Блок ".${blockClassName}" не совпадает с ожидаемым слагом компонента "${expectedSlug}".`;
  },
  emptyFallback(variableName) {
    return `@cssprop "${variableName}": пустой fallback в квадратных скобках.`;
  },
  forbiddenDeclaration(variableName) {
    return `Неожиданное объявление собственной переменной блока "${variableName}" — потребляйте через var("${variableName}", <fallback>).`;
  },
  foreignBlockSelector(className, blockRoot) {
    return `Селектор ссылается на чужой блок ".${className}" (корень ".${blockRoot}") — стилизуйте только блоки этого файла; дочерние настраивайте каскадом CSS custom properties.`;
  },
  malformedEntry(rawLine) {
    return `Некорректная запись @cssprop — ожидается "@cssprop [{<type>}] --block-property — описание [fallback]", получено "${rawLine}".`;
  },
  misplacedCssdoc(blockClassName) {
    return `Записи @cssprop должны быть в одном cssdoc-блоке непосредственно над базовым селектором ".${blockClassName}".`;
  },
  missingDescription(variableName) {
    return `@cssprop "${variableName}": нет описания после длинного тире.`;
  },
  missingDocumentation(variableNames, blockClassName) {
    return `Нет cssdoc для ${variableNames.join(', ')} — добавьте @cssprop над ".${blockClassName}".`;
  },
  nestedGlobalAttributeSelector(selector) {
    return `Не вкладывайте голый "${selector}" в ":global(...)" — используйте "&:global([attr])" или ":global(.block[attr])"; вложенный голый селектор атрибута под ":global()" даёт хрупкий селектор с обратным порядком.`;
  },
  noPxUnits() {
    return 'Для масштабируемых размеров используйте rem; px допустим для html font-size, брейкпоинтов, hairline-границ 1px и радиуса 999px.';
  },
  platformBlockInVendor(className) {
    return `Платформенный блок ".${className}" недопустим в vendor-стилях — тема vendor только через CSS custom properties платформы.`;
  },
  singleBlockMismatch(blockClassName, expectedSlug) {
    return `Единственный блок ".${blockClassName}" должен точно совпадать со слагом компонента "${expectedSlug}".`;
  },
  unbalancedFallback(variableName) {
    return `@cssprop "${variableName}": несбалансированные квадратные скобки в описании.`;
  },
  unusedEntry(variableName) {
    return `@cssprop "${variableName}" нигде не используется в блоке — удалите запись или верните использование.`;
  },
  vendorBlockInPlatform(className) {
    return `Vendor-блок ".${className}" недопустим в стилях платформенного компонента — интеграция vendor только через CSS custom properties.`;
  },
} satisfies StylelintMessages;

export { stylelintMessagesRu };
