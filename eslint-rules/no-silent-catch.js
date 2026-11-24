/**
 * `tab-bat/no-silent-catch` (CONTRIBUTING.md, rule 6: an error is handled or passed on).
 *
 * Reports a `catch` clause that neither uses its error nor throws, and a `.catch(callback)`
 * whose callback ignores the error and only returns a constant (or nothing). Such a place
 * says what the caller does next in a comment starting `ignore:`, inside the clause or the
 * callback, on the line of the call or the line above it, or right above the statement that
 * holds the call.
 */

const IGNORE = /^\s*\**\s*ignore:/;

/** Whether a comment says what happens next. */
const isIgnoreComment = (comment) => IGNORE.test(comment.value);

const isFunction = (node) =>
  node.type === 'ArrowFunctionExpression' ||
  node.type === 'FunctionExpression' ||
  node.type === 'FunctionDeclaration';

/** Whether a `throw` is somewhere in `node`, outside nested functions. */
function hasThrow(node, visitorKeys) {
  if (node.type === 'ThrowStatement') return true;
  if (isFunction(node)) return false;
  for (const key of visitorKeys[node.type] ?? []) {
    const child = node[key];
    const children = Array.isArray(child) ? child : [child];
    for (const c of children) {
      if (c && typeof c.type === 'string' && hasThrow(c, visitorKeys)) return true;
    }
  }
  return false;
}

/** A value that does not depend on the error or on anything done in the callback. */
function isConstant(node) {
  if (!node) return true;
  switch (node.type) {
    case 'Literal':
    case 'Identifier':
      return true;
    case 'TemplateLiteral':
      return node.expressions.length === 0;
    case 'UnaryExpression':
      return isConstant(node.argument);
    case 'ArrayExpression':
      return node.elements.every((e) => e === null || isConstant(e));
    case 'ObjectExpression':
      return node.properties.every(
        (p) => p.type === 'Property' && !p.computed && isConstant(p.value),
      );
    case 'TSAsExpression':
    case 'TSSatisfiesExpression':
    case 'TSNonNullExpression':
      return isConstant(node.expression);
    default:
      return false;
  }
}

/** The line of the statement that holds `node`. */
function statementLine(node) {
  let at = node;
  while (at.parent && !/(Statement|Declaration)$/.test(at.type)) at = at.parent;
  return at.loc.start.line;
}

/** Whether a function body does nothing but return constants. */
function returnsOnlyConstants(fn) {
  if (fn.body.type !== 'BlockStatement') return isConstant(fn.body);
  return fn.body.body.every(
    (statement) =>
      statement.type === 'EmptyStatement' ||
      (statement.type === 'ReturnStatement' && isConstant(statement.argument)),
  );
}

/** Whether the first parameter (the error) is missing or never read. */
function ignoresError(sourceCode, owner, param) {
  if (!param) return true;
  const variables = sourceCode.getDeclaredVariables(owner);
  return variables.every((variable) => {
    // Only the variables the parameter declares, not other parameters of a function.
    const fromParam = variable.defs.some(
      (def) => def.name.range[0] >= param.range[0] && def.name.range[1] <= param.range[1],
    );
    return !fromParam || variable.references.length === 0;
  });
}

/** @type {import('eslint').Rule.RuleModule} */
export default {
  meta: {
    type: 'problem',
    docs: {
      description:
        'A catch that neither uses the error nor throws says what the caller does next (`ignore:`)',
    },
    schema: [],
    messages: {
      silent:
        'Silent catch: handle or pass the error on, or say what the caller does next in a comment starting "ignore:" (CONTRIBUTING.md, rule 6).',
    },
  },
  create(context) {
    const sourceCode = context.sourceCode;
    const comments = sourceCode.getAllComments().filter(isIgnoreComment);

    /** Whether an `ignore:` comment is inside `[from, to]` or on the given lines. */
    const explained = (range, lines) =>
      comments.some(
        (c) =>
          (c.range[0] >= range[0] && c.range[1] <= range[1]) ||
          lines.includes(c.loc.start.line) ||
          lines.includes(c.loc.end.line),
      );

    return {
      CatchClause(node) {
        if (!ignoresError(sourceCode, node, node.param)) return;
        if (hasThrow(node.body, sourceCode.visitorKeys)) return;
        const line = node.loc.start.line;
        if (explained(node.range, [line - 1, line])) return;
        context.report({ node, messageId: 'silent' });
      },
      CallExpression(node) {
        const callee = node.callee;
        if (
          callee.type !== 'MemberExpression' ||
          callee.computed ||
          callee.property.type !== 'Identifier' ||
          callee.property.name !== 'catch' ||
          node.arguments.length !== 1
        ) {
          return;
        }
        const callback = node.arguments[0];
        if (callback.type !== 'ArrowFunctionExpression' && callback.type !== 'FunctionExpression') {
          return;
        }
        if (!ignoresError(sourceCode, callback, callback.params[0])) return;
        if (!returnsOnlyConstants(callback)) return;
        const start = node.loc.start.line;
        const at = callee.property.loc.start.line;
        const statement = statementLine(node);
        if (explained(callback.range, [start - 1, start, at - 1, at, statement - 1])) return;
        context.report({ node: callee.property, messageId: 'silent' });
      },
    };
  },
};
