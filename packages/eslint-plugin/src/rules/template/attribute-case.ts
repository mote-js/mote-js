import type { Rule } from 'eslint';
import type { MoteJsAttribute, MoteJsElement, MoteJsProgram } from '../../template/parser.js';

/** Корни foreign-контента: их словарь атрибутов хранит регистр, в отличие от HTML-разметки */
const FOREIGN_TAGS = new Set(['math', 'svg']);

const MESSAGES = {
  attributeCase:
    'Attribute "{{name}}" is written in camelCase: mote-js markup attributes are kebab-case, camelCase belongs to m-bind object keys — write "{{kebab}}".',
};

/** kebab-case: граница строчной/цифры и заглавной → дефис + строчная (`isPrimary` → `is-primary`) */
function toKebabCase(name: string): string {
  return name.replaceAll(/([a-z\d])([A-Z])/g, '$1-$2').toLowerCase();
}

const templateAttributeCaseRule: Rule.RuleModule = {
  /**
   * @param context Контекст правила.
   * @returns Посетители узлов.
   */
  create(context) {
    /**
     * Репортит атрибут с camelCase-именем. Фикс механический: kebab-написание того же имени — то,
     * чего требует контракт разметки, поэтому он применяется всегда.
     *
     * @param attribute Атрибут для репорта.
     */
    function report(attribute: MoteJsAttribute): void {
      const kebab = toKebabCase(attribute.name);
      context.report({
        data: { kebab, name: attribute.name },
        fix: (fixer: Rule.RuleFixer) =>
          fixer.replaceTextRange([attribute.range[0], attribute.range[0] + attribute.name.length], kebab),
        messageId: 'attributeCase',
        node: attribute as unknown as never,
      });
    }

    /**
     * Обходит дерево; foreign-контекст (svg/math) наследуется потомками, и их атрибуты о регистре
     * не спрашиваются — `viewBox` там законно написан camelCase.
     *
     * @param element Текущий элемент.
     * @param isForeign Находится ли элемент внутри foreign-контента.
     */
    function walk(element: MoteJsElement, isForeign: boolean): void {
      const isForeignElement = isForeign || FOREIGN_TAGS.has(element.tag.toLowerCase());
      if (!isForeignElement) {
        for (const attribute of element.attributes) {
          if (attribute.name !== attribute.name.toLowerCase()) {
            report(attribute);
          }
        }
      }
      for (const child of element.children) {
        if (child.type === 'MoteJsElement') {
          walk(child, isForeignElement);
        }
      }
    }

    return {
      /**
       * Проверяет имена атрибутов всех элементов шаблона.
       *
       * @param node Корневой Program template-парсера.
       */
      Program(node) {
        const { body } = node as unknown as MoteJsProgram;
        for (const child of body) {
          if (child.type === 'MoteJsElement') {
            walk(child, false);
          }
        }
      },
    };
  },
  meta: {
    docs: {
      description:
        'Require kebab-case attribute names in mote-js markup — camelCase belongs to object keys, not the tag.',
    },
    fixable: 'code',
    messages: MESSAGES,
    schema: [],
    type: 'problem',
  },
};

export { templateAttributeCaseRule };
