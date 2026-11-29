/**
 * `tab-bat/no-string-key-lookup` (CONTRIBUTING.md, rule 4: a name from outside is looked up
 * only in a `Map` or among own properties).
 *
 * Needs the types. Reports `object[key]` and `key in object` whose key is, or may be, any
 * text (`string`, a template such as `` `${string}-x` ``): such a key finds what every object
 * inherits (`constructor`, `__proto__`) as if it were there. Not reported: keys of a literal
 * union or `keyof`, branded ids (`ListId`, `DeviceId`: checked where they came in), numbers,
 * a lookup right behind `Object.hasOwn(object, key)` (in `&&`, `?:` or `if`, or after
 * `if (!Object.hasOwn(object, key)) continue;` and the like in the same block), and
 * `name in Object.prototype` (the check for inherited names itself). Fixes: a
 * `Map`, `own(object, key)` and `setOwn` from `src/lib/guards.ts`, or a branded key.
 */
import ts from 'typescript';

/** Whether a type is, or in a union includes, text that could be any name. */
function anyText(type) {
  if (type.isUnion()) return type.types.some(anyText);
  // A brand (`string & { __brand }`) is an intersection: a checked id.
  if (type.flags & ts.TypeFlags.Intersection) return false;
  return Boolean(
    type.flags & (ts.TypeFlags.String | ts.TypeFlags.TemplateLiteral | ts.TypeFlags.StringMapping),
  );
}

const isFunction = (node) =>
  node.type === 'ArrowFunctionExpression' ||
  node.type === 'FunctionExpression' ||
  node.type === 'FunctionDeclaration';

/** Whether `node` lies inside `outer` (by position). */
const within = (node, outer) =>
  Boolean(outer) && node.range[0] >= outer.range[0] && node.range[1] <= outer.range[1];

/** The parts of a chain of `&&`. */
function conjuncts(node) {
  if (node.type === 'LogicalExpression' && node.operator === '&&') {
    return [...conjuncts(node.left), ...conjuncts(node.right)];
  }
  return [node];
}

/** The parts of a chain of `||`. */
function disjuncts(node) {
  if (node.type === 'LogicalExpression' && node.operator === '||') {
    return [...disjuncts(node.left), ...disjuncts(node.right)];
  }
  return [node];
}

/** @type {import('eslint').Rule.RuleModule} */
export default {
  meta: {
    type: 'problem',
    docs: {
      description: 'A name that may be any text is looked up only in a Map or among own properties',
    },
    schema: [],
    messages: {
      lookup:
        'A key of type string may name what every object inherits: use a Map, own()/setOwn() from src/lib/guards.ts, Object.hasOwn(object, key) first, or a checked (branded) id (CONTRIBUTING.md, rule 4).',
    },
  },
  create(context) {
    const sourceCode = context.sourceCode;
    const services = sourceCode.parserServices;
    if (!services?.program || !services.esTreeNodeToTSNodeMap) return {};
    const checker = services.program.getTypeChecker();
    const typeOf = (node) => checker.getTypeAtLocation(services.esTreeNodeToTSNodeMap.get(node));
    const text = (node) => sourceCode.getText(node);

    /** Whether a condition says `Object.hasOwn(object, key)`. */
    const ownCheck = (condition, objectText, keyText) =>
      conjuncts(condition).some(
        (part) =>
          part.type === 'CallExpression' &&
          part.callee.type === 'MemberExpression' &&
          !part.callee.computed &&
          text(part.callee) === 'Object.hasOwn' &&
          part.arguments.length === 2 &&
          text(part.arguments[0]) === objectText &&
          text(part.arguments[1]) === keyText,
      );

    /** Whether the lookup stands right behind `Object.hasOwn(object, key)`. */
    function guarded(node, object, key) {
      const objectText = text(object);
      const keyText = text(key);
      for (let at = node; at.parent && !isFunction(at); at = at.parent) {
        const parent = at.parent;
        if (
          parent.type === 'LogicalExpression' &&
          parent.operator === '&&' &&
          parent.right === at &&
          ownCheck(parent.left, objectText, keyText)
        ) {
          return true;
        }
        if (
          parent.type === 'ConditionalExpression' &&
          parent.consequent === at &&
          ownCheck(parent.test, objectText, keyText)
        ) {
          return true;
        }
        if (
          parent.type === 'IfStatement' &&
          within(at, parent.consequent) &&
          ownCheck(parent.test, objectText, keyText)
        ) {
          return true;
        }
        // `if (!Object.hasOwn(object, key)) continue;` (or return, break, throw) before it.
        if (parent.type === 'BlockStatement' || parent.type === 'Program') {
          const before = parent.body.slice(0, parent.body.indexOf(at));
          if (before.some((statement) => leavesUnlessOwn(statement, objectText, keyText))) {
            return true;
          }
        }
      }
      return false;
    }

    /** Whether a statement is `if (!Object.hasOwn(object, key)) continue;` or the like. */
    function leavesUnlessOwn(statement, objectText, keyText) {
      if (statement.type !== 'IfStatement' || statement.alternate) return false;
      const exits = (node) =>
        ['ContinueStatement', 'ReturnStatement', 'BreakStatement', 'ThrowStatement'].includes(
          node.type,
        ) ||
        (node.type === 'BlockStatement' && node.body.length === 1 && exits(node.body[0]));
      if (!exits(statement.consequent)) return false;
      return disjuncts(statement.test).some(
        (part) =>
          part.type === 'UnaryExpression' &&
          part.operator === '!' &&
          ownCheck(part.argument, objectText, keyText),
      );
    }

    /** Arrays, tuples and texts are indexed by number; a string key there is no name. */
    const listLike = (type) =>
      checker.isArrayLikeType(type) || Boolean(type.flags & ts.TypeFlags.StringLike);

    return {
      MemberExpression(node) {
        if (!node.computed) return;
        if (!anyText(typeOf(node.property))) return;
        if (listLike(typeOf(node.object))) return;
        if (guarded(node, node.object, node.property)) return;
        context.report({ node: node.property, messageId: 'lookup' });
      },
      BinaryExpression(node) {
        if (node.operator !== 'in' || node.left.type === 'PrivateIdentifier') return;
        // `name in Object.prototype` asks just that: whether every object inherits it.
        if (text(node.right) === 'Object.prototype') return;
        if (!anyText(typeOf(node.left))) return;
        context.report({ node: node.left, messageId: 'lookup' });
      },
    };
  },
};
