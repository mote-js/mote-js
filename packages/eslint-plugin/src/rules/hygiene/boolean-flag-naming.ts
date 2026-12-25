import { AST_NODE_TYPES, type ParserServices, type TSESLint, type TSESTree } from '@typescript-eslint/utils';
import ts from 'typescript';

import {
  isConventionalBooleanCallableName,
  isConventionalBooleanFlagName,
  isConventionallyNamedBooleanMember,
} from './boolean-flag-patterns.js';

/** Report ids of this rule. */
type BooleanFlagMessageId = 'booleanCallableName' | 'booleanFlagName' | 'booleanMemberName';

/** Rule context as the parser hands it over, `sourceCode.parserServices` included. */
type BooleanFlagRuleContext = TSESLint.RuleContext<BooleanFlagMessageId, []>;

/** Rule shape: the engine's own `RuleModule`, so the visitor nodes stay `TSESTree`. */
type BooleanFlagRuleModule = TSESLint.RuleModule<BooleanFlagMessageId>;

/**
 * The two compiler handles boolean inference needs. Both are null for a file the parser
 * produced no program for, and every check then degrades to the syntactic heuristics.
 */
type BooleanFlagTypeServices = {
  checker: null | ts.TypeChecker;
  esTreeNodeToTSNodeMap: EsTreeNodeToTSNodeMap | null;
};

/** Which name convention a binding is checked against. */
type BooleanFlagVariant = 'callable' | 'flag';

/** AST-to-source-node map of the typed parser; absent when the file carries no type info. */
type EsTreeNodeToTSNodeMap = NonNullable<ParserServices['esTreeNodeToTSNodeMap']>;

const MESSAGES = {
  booleanCallableName: 'Boolean callable "{{name}}" must read as a question (is*, has*, can*, should*, must*, …).',
  booleanFlagName:
    'Boolean flag "{{name}}" must be is*, has*, or a native DOM mirror name (checked, disabled, required, …) — not show*/hide* or arbitrary names.',
  booleanMemberName:
    'Boolean option "{{name}}" must not be named show*/hide*: a flag states a condition, it does not ask for an action.',
};

const booleanFlagNamingRule: BooleanFlagRuleModule = {
  /**
   * @param context Контекст правила.
   * @returns Посетители узлов.
   */
  create(context) {
    const { parserServices } = context.sourceCode;
    const checker = parserServices?.program?.getTypeChecker() ?? null;
    const esTreeNodeToTSNodeMap = parserServices?.esTreeNodeToTSNodeMap ?? null;
    const typeServices: BooleanFlagTypeServices = { checker, esTreeNodeToTSNodeMap };

    return {
      /**
       * @param node Узел стрелочной функции.
       * @returns
       */
      ArrowFunctionExpression(node) {
        for (const parameterNode of node.params) {
          reportIfBooleanBinding(context, typeServices, parameterNode, 'flag');
        }
      },
      /**
       * @param node Узел объявления функции.
       * @returns
       */
      FunctionDeclaration(node) {
        for (const parameterNode of node.params) {
          reportIfBooleanBinding(context, typeServices, parameterNode, 'flag');
        }

        if (node.id && isBooleanReturningCallable(node, checker, esTreeNodeToTSNodeMap)) {
          reportCallableName(context, node.id);
        }
      },
      /**
       * @param node Узел function expression.
       * @returns
       */
      FunctionExpression(node) {
        for (const parameterNode of node.params) {
          reportIfBooleanBinding(context, typeServices, parameterNode, 'flag');
        }

        if (node.id && isBooleanReturningCallable(node, checker, esTreeNodeToTSNodeMap)) {
          reportCallableName(context, node.id);
        }
      },
      /**
       * @param node Узел поля класса.
       * @returns
       */
      PropertyDefinition(node) {
        const { key } = node;

        if (key.type === AST_NODE_TYPES.Identifier && isBooleanTypedEstreeNode(node, checker, esTreeNodeToTSNodeMap)) {
          reportFlagName(context, key);
        }
      },
      /**
       * @param node Узел свойства type/interface.
       * @returns
       */
      TSPropertySignature(node) {
        const { key } = node;

        if (key.type === AST_NODE_TYPES.Identifier && isBooleanTypedEstreeNode(node, checker, esTreeNodeToTSNodeMap)) {
          reportMemberName(context, key);
        }
      },
      /**
       * @param declaratorNode Узел декларатора.
       * @returns
       */
      VariableDeclarator(declaratorNode) {
        const { id, init } = declaratorNode;

        if (
          init &&
          (init.type === AST_NODE_TYPES.ArrowFunctionExpression || init.type === AST_NODE_TYPES.FunctionExpression)
        ) {
          if (
            id.type === AST_NODE_TYPES.Identifier &&
            isBooleanReturningCallable(init, checker, esTreeNodeToTSNodeMap)
          ) {
            reportCallableName(context, id);
          }

          return;
        }

        reportIfBooleanBinding(context, typeServices, id, 'flag', init);
      },
    };
  },
  meta: {
    docs: {
      description:
        'Require conventional names for boolean flags and predicates (question verbs or native DOM mirrors).',
    },
    messages: MESSAGES,
    schema: [],
    type: 'suggestion',
  },
};

/**
 * @param checker TypeChecker компилятора либо null.
 * @param type Тип выражения.
 * @returns
 */
function isBooleanLikeType(checker: null | ts.TypeChecker, type: ts.Type): boolean {
  const target = type.isUnion() ? type : (checker?.getBaseTypeOfLiteralType(type) ?? type);

  if (target.flags & ts.TypeFlags.Boolean) {
    return true;
  }

  if (target.flags & ts.TypeFlags.BooleanLiteral) {
    return true;
  }

  if (!type.isUnion()) {
    return false;
  }

  return type.types.every((member) => {
    if (member.flags & ts.TypeFlags.Undefined || member.flags & ts.TypeFlags.Null) {
      return true;
    }

    return isBooleanLikeType(checker, member);
  });
}

/**
 * @param node Узел функции.
 * @param checker TypeChecker компилятора либо null.
 * @param esTreeNodeToTSNodeMap Карта узлов.
 * @returns
 */
function isBooleanReturningCallable(
  node: TSESTree.Node,
  checker: null | ts.TypeChecker,
  esTreeNodeToTSNodeMap: EsTreeNodeToTSNodeMap | null,
): boolean {
  if (!checker || !esTreeNodeToTSNodeMap) {
    return false;
  }

  const tsNode = esTreeNodeToTSNodeMap.get(node);

  if (!ts.isFunctionLike(tsNode)) {
    return false;
  }

  const signature = checker.getSignatureFromDeclaration(tsNode);

  if (!signature) {
    return false;
  }

  const returnType = checker.getReturnTypeOfSignature(signature);

  return isBooleanLikeType(checker, returnType);
}

/**
 * @param node Узел, тип которого читается.
 * @param checker TypeChecker компилятора либо null.
 * @param esTreeNodeToTSNodeMap Карта узлов.
 * @returns
 */
function isBooleanTypedEstreeNode(
  node: TSESTree.Node,
  checker: null | ts.TypeChecker,
  esTreeNodeToTSNodeMap: EsTreeNodeToTSNodeMap | null,
): boolean {
  if (!checker || !esTreeNodeToTSNodeMap) {
    return false;
  }

  return isBooleanLikeType(checker, checker.getTypeAtLocation(esTreeNodeToTSNodeMap.get(node)));
}

/**
 * @param init Инициализатор либо null.
 * @returns
 */
function isLiteralBooleanInitializer(init: null | TSESTree.Expression | undefined): boolean {
  return init?.type === AST_NODE_TYPES.Literal && typeof init.value === 'boolean';
}

/**
 * @param context Контекст правила.
 * @param identifierNode Имя предиката.
 * @returns
 */
function reportCallableName(context: BooleanFlagRuleContext, identifierNode: TSESTree.Identifier): void {
  if (isConventionalBooleanCallableName(identifierNode.name)) {
    return;
  }

  context.report({
    data: { name: identifierNode.name },
    messageId: 'booleanCallableName',
    node: identifierNode,
  });
}

/**
 * @param context Контекст правила.
 * @param identifierNode Имя флага.
 * @returns
 */
function reportFlagName(context: BooleanFlagRuleContext, identifierNode: TSESTree.Identifier): void {
  if (isConventionalBooleanFlagName(identifierNode.name)) {
    return;
  }

  context.report({
    data: { name: identifierNode.name },
    messageId: 'booleanFlagName',
    node: identifierNode,
  });
}

/**
 * @param context Контекст правила.
 * @param typeServices Сервисы компилятора.
 * @param patternNode Паттерн параметра или binding.
 * @param kind Проверяемое имя — предикат или флаг.
 * @param [initNode] Инициализатор binding.
 * @returns
 */
function reportIfBooleanBinding(
  context: BooleanFlagRuleContext,
  typeServices: BooleanFlagTypeServices,
  patternNode: TSESTree.Node,
  kind: BooleanFlagVariant,
  initNode?: null | TSESTree.Expression,
): void {
  const { checker, esTreeNodeToTSNodeMap } = typeServices;

  if (patternNode.type === AST_NODE_TYPES.Identifier) {
    const isBoolean =
      isBooleanTypedEstreeNode(patternNode, checker, esTreeNodeToTSNodeMap) || isLiteralBooleanInitializer(initNode);

    if (!isBoolean) {
      return;
    }

    if (kind === 'callable') {
      reportCallableName(context, patternNode);
    } else {
      reportFlagName(context, patternNode);
    }

    return;
  }

  if (patternNode.type === AST_NODE_TYPES.AssignmentPattern) {
    reportIfBooleanBinding(context, typeServices, patternNode.left, kind, initNode);

    return;
  }

  if (patternNode.type !== AST_NODE_TYPES.ObjectPattern) {
    return;
  }

  for (const propertyNode of patternNode.properties) {
    if (propertyNode.type === AST_NODE_TYPES.RestElement) {
      reportIfBooleanBinding(context, typeServices, propertyNode.argument, kind, initNode);
      continue;
    }

    const { key } = propertyNode;

    // Ключ шаблона — не авторское имя: оно приходит из объявленного поля, где префикс диктует
    // словарь платформы (тот же принцип у `TSPropertySignature`). Здесь только запрет императива.
    if (
      key.type === AST_NODE_TYPES.Identifier &&
      isBooleanTypedEstreeNode(propertyNode, checker, esTreeNodeToTSNodeMap)
    ) {
      reportMemberName(context, key);
    }

    // Шорткат берёт spelling поля, и проверяя ещё и его значение правило просит переименовать чужой
    // контракт. Авторское имя появляется вместе с алиасом — вот он и проходит проверку флага.
    if (!propertyNode.shorthand) {
      reportIfBooleanBinding(context, typeServices, propertyNode.value, kind, initNode);
    }
  }
}

/**
 * Имя поля типа — часть контракта, который читают и шаблоны, и документация: префикс здесь диктует
 * словарь платформы, а не стиль функции. Остаётся запрет на императив.
 *
 * @param context Контекст правила.
 * @param identifierNode Имя поля.
 * @returns
 */
function reportMemberName(context: BooleanFlagRuleContext, identifierNode: TSESTree.Identifier): void {
  if (isConventionallyNamedBooleanMember(identifierNode.name)) {
    return;
  }

  context.report({
    data: { name: identifierNode.name },
    messageId: 'booleanMemberName',
    node: identifierNode,
  });
}

export { booleanFlagNamingRule };
