/**
 * `tab-bat/log-ids` (the ids in the diagnostic log, see `src/lib/diagnostics.ts`).
 *
 * Looks at the data of a diagnostic log entry: every object written in the arguments of a call
 * of `log(...)`, `logUnlessPrivate(...)` or `something.log(...)` (not `console.log`). Reports:
 * - a shortened id: `.slice(0, n)`, `.substring(...)` or `.substr(...)` there. The log holds
 *   full ids, so that an entry matches another one and the tree in the saved file without
 *   guessing.
 * - a field named like a property of an object (`nodeId`, `listIds`): the field is named after
 *   the kind of id (`node`, `lists`), or a role and the kind (`openerTab`).
 * - a count under the name of a kind (`tabs: closed.length`): `tabs` holds tab ids; a count
 *   is `tabCount`.
 */

/** The kinds whose plural names hold ids, never a count. */
const PLURALS = new Set([
  'nodes',
  'lists',
  'members',
  'devices',
  'places',
  'windows',
  'tabs',
  'groups',
]);

const SHORTENING = new Set(['slice', 'substring', 'substr']);

/** Whether a call writes into the diagnostic log. */
function isLogCall(node) {
  const callee = node.callee;
  if (callee.type === 'Identifier')
    return callee.name === 'log' || callee.name === 'logUnlessPrivate';
  return (
    callee.type === 'MemberExpression' &&
    !callee.computed &&
    callee.property.type === 'Identifier' &&
    callee.property.name === 'log' &&
    !(callee.object.type === 'Identifier' && ['console', 'Math'].includes(callee.object.name))
  );
}

const keyName = (property) => {
  if (property.computed) return undefined;
  if (property.key.type === 'Identifier') return property.key.name;
  if (property.key.type === 'Literal' && typeof property.key.value === 'string') {
    return property.key.value;
  }
  return undefined;
};

/** Whether an expression is a number of things: `x.length`, `x.size` or a number. */
const isCount = (value) =>
  (value.type === 'Literal' && typeof value.value === 'number') ||
  (value.type === 'MemberExpression' &&
    !value.computed &&
    value.property.type === 'Identifier' &&
    (value.property.name === 'length' || value.property.name === 'size'));

/** Every node below `node` (inclusive), in order. */
function* below(node) {
  yield node;
  for (const [key, value] of Object.entries(node)) {
    if (key === 'parent') continue;
    const children = Array.isArray(value) ? value : [value];
    for (const child of children) {
      if (child && typeof child === 'object' && typeof child.type === 'string') yield* below(child);
    }
  }
}

/** @type {import('eslint').Rule.RuleModule} */
export default {
  meta: {
    type: 'problem',
    docs: { description: 'Ids in the diagnostic log are full and named after their kind' },
    schema: [],
    messages: {
      short:
        'The diagnostic log holds full ids, never shortened ones (src/lib/diagnostics.ts, "Ids in the log").',
      name: 'Name a field of ids after its kind ("{{suggestion}}"), not "{{name}}" (src/lib/diagnostics.ts, "Ids in the log").',
      count:
        '"{{name}}" holds ids; a count is "{{suggestion}}" (src/lib/diagnostics.ts, "Ids in the log").',
    },
  },
  create(context) {
    return {
      CallExpression(node) {
        if (!isLogCall(node)) return;
        for (const argument of node.arguments) {
          for (const inner of below(argument)) {
            if (
              inner.type === 'CallExpression' &&
              inner.callee.type === 'MemberExpression' &&
              !inner.callee.computed &&
              inner.callee.property.type === 'Identifier' &&
              SHORTENING.has(inner.callee.property.name) &&
              (inner.callee.property.name !== 'slice' ||
                (inner.arguments.length === 2 &&
                  inner.arguments[0].type === 'Literal' &&
                  inner.arguments[0].value === 0))
            ) {
              context.report({ node: inner, messageId: 'short' });
            }
            // A parameter's pattern (`({ tabIds }) => ...`) names what it reads, not the entry.
            if (inner.type !== 'Property' || inner.parent?.type === 'ObjectPattern') continue;
            const name = keyName(inner);
            if (name === undefined) continue;
            const id = /^(.*?)Ids?$/.exec(name);
            if (id && id[1] !== '') {
              const suggestion = name.endsWith('s') ? `${id[1]}s` : id[1];
              context.report({ node: inner.key, messageId: 'name', data: { name, suggestion } });
            } else if (PLURALS.has(name) && isCount(inner.value)) {
              const suggestion = `${name.slice(0, -1)}Count`;
              context.report({ node: inner.key, messageId: 'count', data: { name, suggestion } });
            }
          }
        }
      },
    };
  },
};
