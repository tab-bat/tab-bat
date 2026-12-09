/**
 * `tab-bat/log-ids` (the ids in the diagnostic log, see `src/lib/diagnostics.ts`).
 *
 * Looks at the data of a diagnostic log entry: every object written in the arguments of a call
 * of `log(...)`, `logUnlessPrivate(...)`, `deps.log(...)`, `this.log(...)`, `this.deps.log(...)`
 * or `diagnostics.add(...)` (not `console.log`, not another object's `log`), also one held in a
 * `const` of the same file (`const data = { ... }; log('x', data)`). What a function returns
 * (`log('view', describeMessage(...))`) is not looked at. Reports:
 * - a shortened id: `.slice(0, n)`, `.slice(2, 10)`, `.slice(-n)`, `.substring(...)`,
 *   `.substr(...)`, `.split(...)[0]` or a helper called `short...`, `truncate...` and the like,
 *   under a field named after a kind (`node`, `openerTab`, ...) or not under a field. The log
 *   holds full ids, so that an entry matches another one and the tree in the saved file
 *   without guessing. Text that is no id (`message: text.slice(0, 200)`) and a capped list
 *   (`tabs: tabIds.slice(0, 20)`) are not reported.
 * - a field named like a property of an object (`nodeId`, `listIds`, `tabID`, `node_id`): the
 *   field is named after the kind of id (`node`, `lists`), or a role and the kind (`openerTab`).
 * - a count under the name of a kind (`tabs: closed.length`, `tabs: count`, `tabs: n + 1`):
 *   `tabs` holds tab ids; a count is `tabCount`.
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

/** A field named after a kind of id, alone (`node`) or with a role in front (`openerTab`). */
const KIND_FIELD =
  /^(?:node|list|member|device|place|window|tab|group)s?$|(?:Node|List|Member|Device|Place|Window|Tab|Group)s?$/;

/** A helper that shortens: `short(id)`, `shortId(id)`, `truncate(id, 8)`. */
const SHORTENER = /^(?:short|abbrev|truncat|clip|ellips)/i;

/** A name that holds a number of things: `count`, `total`, `closedCount`. */
const COUNT_NAME = /^(?:count|total|number|num|n)$|(?:Count|Total|Number)$/;

/** The receivers of the diagnostic log: `deps`, `diagnostics`, `this` and `this.deps`. */
function isLogReceiver(object) {
  if (object.type === 'ThisExpression') return true;
  if (object.type === 'Identifier') return object.name === 'deps' || object.name === 'diagnostics';
  return (
    object.type === 'MemberExpression' &&
    !object.computed &&
    object.object.type === 'ThisExpression' &&
    object.property.type === 'Identifier' &&
    (object.property.name === 'deps' || object.property.name === 'diagnostics')
  );
}

/** Whether a call writes into the diagnostic log. */
function isLogCall(node) {
  const callee = node.callee;
  if (callee.type === 'Identifier')
    return callee.name === 'log' || callee.name === 'logUnlessPrivate';
  if (
    callee.type !== 'MemberExpression' ||
    callee.computed ||
    callee.property.type !== 'Identifier'
  ) {
    return false;
  }
  const name = callee.property.name;
  if (name === 'add')
    return callee.object.type !== 'ThisExpression' && isLogReceiver(callee.object);
  return (name === 'log' || name === 'logUnlessPrivate') && isLogReceiver(callee.object);
}

const keyName = (property) => {
  if (property.key.type === 'Literal' && typeof property.key.value === 'string') {
    return property.key.value;
  }
  if (property.computed) return undefined;
  if (property.key.type === 'Identifier') return property.key.name;
  return undefined;
};

/** Whether an expression is a number of things: `x.length`, `x.size`, a number, a sum, `count`. */
const isCount = (value) =>
  (value.type === 'Literal' && typeof value.value === 'number') ||
  (value.type === 'MemberExpression' &&
    !value.computed &&
    value.property.type === 'Identifier' &&
    (value.property.name === 'length' || value.property.name === 'size')) ||
  (value.type === 'BinaryExpression' && ['+', '-', '*', '/', '%'].includes(value.operator)) ||
  (value.type === 'Identifier' && COUNT_NAME.test(value.name)) ||
  (value.type === 'CallExpression' &&
    value.callee.type === 'MemberExpression' &&
    value.callee.object.type === 'Identifier' &&
    value.callee.object.name === 'Math');

const isNegativeNumber = (node) =>
  node.type === 'UnaryExpression' &&
  node.operator === '-' &&
  node.argument.type === 'Literal' &&
  typeof node.argument.value === 'number';

/** The name of what a call calls: `slice` for `a.slice(...)`, `short` for `short(...)`. */
function calleeName(call) {
  const callee = call.callee;
  if (callee.type === 'Identifier') return callee.name;
  if (
    callee.type === 'MemberExpression' &&
    !callee.computed &&
    callee.property.type === 'Identifier'
  )
    return callee.property.name;
  return undefined;
}

/** Whether a node cuts something short: see the list at the top. */
function isShortening(node) {
  if (node.type === 'MemberExpression') {
    return (
      node.computed &&
      node.property.type === 'Literal' &&
      node.property.value === 0 &&
      node.object.type === 'CallExpression' &&
      calleeName(node.object) === 'split'
    );
  }
  if (node.type !== 'CallExpression') return false;
  const name = calleeName(node);
  if (name === undefined) return false;
  if (name === 'substring' || name === 'substr') return node.callee.type === 'MemberExpression';
  if (name === 'slice') {
    return (
      node.callee.type === 'MemberExpression' &&
      (node.arguments.length === 2 ||
        (node.arguments.length === 1 && isNegativeNumber(node.arguments[0])))
    );
  }
  return SHORTENER.test(name);
}

/**
 * Whether a shortening is not about an id: it sits under a field that is no kind of id
 * (`message: text.slice(0, 200)`), or it is the whole value of a plural field (a capped list,
 * `tabs: tabIds.slice(0, 20)`).
 */
function isNoIdShortening(node) {
  for (let at = node; at.parent; at = at.parent) {
    const parent = at.parent;
    if (parent.type === 'Property' && parent.value === at) {
      const name = keyName(parent);
      if (name === undefined) return false;
      if (!KIND_FIELD.test(name)) return true;
      return node === at && node.type === 'CallExpression' && name.endsWith('s');
    }
  }
  return false;
}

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
        'The diagnostic log holds full ids, never shortened ones (src/lib/diagnostics.ts, "Ids in the log"); for a text that is no id, use an eslint-disable with the reason.',
      name: 'Name a field of ids after its kind ("{{suggestion}}"), not "{{name}}" (src/lib/diagnostics.ts, "Ids in the log").',
      count:
        '"{{name}}" holds ids; a count is "{{suggestion}}" (src/lib/diagnostics.ts, "Ids in the log").',
    },
  },
  create(context) {
    /** The object a `const` holds, for `log('x', data)` and `{ ...data }`. */
    function constObject(identifier) {
      for (let scope = context.sourceCode.getScope(identifier); scope; scope = scope.upper) {
        const variable = scope.set.get(identifier.name);
        if (!variable) continue;
        const definition = variable.defs[0];
        if (
          definition?.type === 'Variable' &&
          definition.parent.kind === 'const' &&
          definition.node.init?.type === 'ObjectExpression'
        ) {
          return definition.node.init;
        }
        return undefined;
      }
      return undefined;
    }

    function check(root, seen) {
      for (const inner of below(root)) {
        if (isShortening(inner) && !isNoIdShortening(inner)) {
          context.report({ node: inner, messageId: 'short' });
        }
        if (
          inner.type === 'Identifier' &&
          (inner === root || inner.parent?.type === 'SpreadElement')
        ) {
          const held = constObject(inner);
          if (held && !seen.has(held)) {
            seen.add(held);
            check(held, seen);
          }
        }
        // A parameter's pattern (`({ tabIds }) => ...`) names what it reads, not the entry.
        if (inner.type !== 'Property' || inner.parent?.type === 'ObjectPattern') continue;
        const name = keyName(inner);
        if (name === undefined) continue;
        const id = /^(.*?)(?:Ids?|ID|IDs|_ids?)$/.exec(name);
        if (id && id[1] !== '') {
          const suggestion = name.endsWith('s') ? `${id[1]}s` : id[1];
          context.report({ node: inner.key, messageId: 'name', data: { name, suggestion } });
        } else if (PLURALS.has(name) && isCount(inner.value)) {
          const suggestion = `${name.slice(0, -1)}Count`;
          context.report({ node: inner.key, messageId: 'count', data: { name, suggestion } });
        }
      }
    }

    return {
      CallExpression(node) {
        if (!isLogCall(node)) return;
        for (const argument of node.arguments) check(argument, new Set());
      },
    };
  },
};
