/**
 * `tab-bat/no-late-current-target` (CONTRIBUTING.md, rule 1: nothing read before an `await`
 * is trusted after it).
 *
 * The browser sets `event.currentTarget` only while the handlers of the event run; after that
 * it is `null`. Reports a read of it from an event that a function got as its parameter, when
 * the read is in a function inside that one (a callback, which may run later) or after an
 * `await` of the function itself. Fix: read the element or its value first, in the handler,
 * and use that.
 */

const isFunction = (node) =>
  node.type === 'ArrowFunctionExpression' ||
  node.type === 'FunctionExpression' ||
  node.type === 'FunctionDeclaration';

/** The function a node is in. */
function functionOf(node) {
  let at = node.parent;
  while (at && !isFunction(at)) at = at.parent;
  return at;
}

/** The function that has `identifier` as its parameter, if one has. */
function parameterOf(identifier, scope) {
  for (let at = scope; at; at = at.upper) {
    const variable = at.set.get(identifier.name);
    if (variable) return variable.defs.find((def) => def.type === 'Parameter')?.node;
  }
  return undefined;
}

/** @type {import('eslint').Rule.RuleModule} */
export default {
  meta: {
    type: 'problem',
    docs: { description: 'event.currentTarget is read while the event is handled, not later' },
    schema: [],
    messages: {
      late: 'currentTarget is null once the event is over: read it (or its value) in the handler, before a callback or an await.',
    },
  },
  create(context) {
    /** Where the awaits seen so far end, by function. */
    const awaits = new Map();
    /** The reads in a handler itself, judged once all its awaits are known. */
    const reads = [];
    const late = (node) => context.report({ node, messageId: 'late' });
    return {
      AwaitExpression(node) {
        const inside = functionOf(node);
        awaits.set(inside, [...(awaits.get(inside) ?? []), node.range[1]]);
      },
      MemberExpression(node) {
        if (node.computed || node.property.name !== 'currentTarget') return;
        if (node.object.type !== 'Identifier') return;
        const handler = parameterOf(node.object, context.sourceCode.getScope(node));
        if (!handler) return;
        if (functionOf(node) === handler) reads.push({ node, handler });
        else late(node);
      },
      'Program:exit'() {
        for (const { node, handler } of reads) {
          if ((awaits.get(handler) ?? []).some((end) => end <= node.range[0])) late(node);
        }
      },
    };
  },
};
