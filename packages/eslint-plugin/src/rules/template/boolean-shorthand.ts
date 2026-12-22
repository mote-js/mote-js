import { BOOLEAN_SORT_ATTRIBUTE_PATTERN } from '../hygiene/boolean-flag-patterns.js';

import type { Rule } from 'eslint';
import type { MoteJsAttribute, MoteJsElement, MoteJsProgram } from '../../template/parser.js';

/** Regex имён boolean-атрибутов шаблона: зеркало HTML + is* / has* пропсы (kebab нормализуется в camel) */
const BOOLEAN_ATTRIBUTE_NAME_PATTERN = new RegExp(`^${BOOLEAN_SORT_ATTRIBUTE_PATTERN}$`, 'u');

const MESSAGES = {
  booleanShorthand:
    'Boolean attribute "{{name}}" must use the shorthand form — presence of an HTML boolean means true, so ="{{value}}" carries no meaning; drop the value or rework the attribute.',
};

const templateBooleanShorthandRule: Rule.RuleModule = {
  /**
   * @param context Контекст правила.
   * @returns Посетители узлов.
   */
  create(context) {
    /**
     * Репортит boolean-атрибут со статическим значением. Фикс безопасен только для значений,
     * значащих «присутствует»: `=""` и `="true"`. Для `"false"` или `"1"` присутствие по-прежнему
     * значит true, и решение «привязать значение или убрать атрибут» — человеческое.
     *
     * @param attribute Атрибут для репорта.
     */
    function report(attribute: MoteJsAttribute): void {
      const value = attribute.value ?? '';
      const isShorthand = value === '' || value === 'true';
      context.report({
        data: { name: attribute.name, value },
        fix: isShorthand
          ? (fixer: Rule.RuleFixer) => fixer.replaceTextRange(attribute.range, attribute.name)
          : undefined,
        messageId: 'booleanShorthand',
        node: attribute as unknown as never,
      });
    }

    return {
      /**
       * Проверяет boolean-имена атрибутов всех элементов шаблона.
       *
       * @param node Корневой Program template-парсера.
       */
      Program(node) {
        const { body } = node as unknown as MoteJsProgram;
        const elements: MoteJsElement[] = [];
        for (const child of body) {
          if (child.type === 'MoteJsElement') {
            elements.push(child);
            collectElements(child, elements);
          }
        }

        for (const element of elements) {
          for (const attribute of element.attributes) {
            if (!BOOLEAN_ATTRIBUTE_NAME_PATTERN.test(toCamelCase(attribute.name))) {
              continue;
            }
            // Голая форма — уже краткая.
            if (attribute.value === null) {
              continue;
            }
            // Значение с `{` — реактивная привязка (`disabled="{done}"`), её не трогаем.
            if (attribute.value.includes('{')) {
              continue;
            }
            report(attribute);
          }
        }
      },
    };
  },
  meta: {
    docs: {
      description: 'Require boolean template attributes in shorthand form — no static ="true" / ="" value.',
    },
    fixable: 'code',
    messages: MESSAGES,
    schema: [],
    type: 'problem',
  },
};

/** Собирает все элементы дерева, включая вложенные */
function collectElements(node: MoteJsElement, collected: MoteJsElement[]): void {
  for (const child of node.children) {
    if (child.type === 'MoteJsElement') {
      collected.push(child);
      collectElements(child, collected);
    }
  }
}

/** kebab → camel: `is-primary` и `isPrimary` — одно имя для словаря */
function toCamelCase(name: string): string {
  return name.replaceAll(/-([a-z0-9])/g, (_, char: string) => char.toUpperCase());
}

export { templateBooleanShorthandRule };
