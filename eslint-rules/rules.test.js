import { RuleTester } from 'eslint';
import ts from 'typescript-eslint';
import { describe, it } from 'vitest';
import plugin, { JSON_PARSE_CAST, SHARED_SET_VALUE } from './index.js';
import { builtinRules } from 'eslint/use-at-your-own-risk';

RuleTester.describe = describe;
RuleTester.it = it;
RuleTester.itOnly = it.only;

const tester = new RuleTester({ languageOptions: { parser: ts.parser } });
const silent = [{ messageId: 'silent' }];

const late = [{ messageId: 'late' }];

tester.run('no-late-current-target', plugin.rules['no-late-current-target'], {
  valid: [
    '(event) => save(event.currentTarget.checked);',
    '(event) => { const on = event.currentTarget.checked; void edit(() => ({ on })); };',
    'async (event) => { const { value } = event.currentTarget; await f(); g(value); };',
    'async (event) => { await save(event.currentTarget.value); };',
    // An await of a function inside is none of the handler.
    '(event) => { void run(async () => { await f(); }); g(event.currentTarget); };',
    // The event of the inner function itself, and no parameter at all.
    '(event) => on("x", (event) => f(event.currentTarget));',
    'const event = make(); () => event.currentTarget;',
    // `target` stays.
    '(event) => void edit(() => event.target);',
  ],
  invalid: [
    { code: '(event) => void edit(() => ({ on: event.currentTarget.checked }));', errors: late },
    { code: 'function f(e) { setTimeout(function () { g(e.currentTarget); }); }', errors: late },
    { code: 'async (event) => { await f(); g(event.currentTarget.value); };', errors: late },
    { code: 'async (event) => { if (await f()) g(event.currentTarget); };', errors: late },
  ],
});

tester.run('no-silent-catch', plugin.rules['no-silent-catch'], {
  valid: [
    // The error is used or passed on.
    'try { f(); } catch (error) { log(error); }',
    'try { f(); } catch { throw new Error("failed"); }',
    'try { f(); } catch { if (x) throw new Error("failed"); }',
    'try { f(); } catch ({ message }) { log(message); }',
    'p.catch((error) => log(error));',
    'p.catch((error) => { throw error; });',
    // Something is done, not just a constant returned.
    'p.catch(() => setStatus("failed"));',
    'p.catch(() => { report(); return undefined; });',
    'p.catch(handle);',
    'p.then(ok, () => undefined);',
    // Said what happens next.
    'try { f(); } catch {\n  // ignore: the caller keeps the old value\n}',
    'try { f(); } catch { /* ignore: kept as it is */ }',
    '// ignore: retried next round\ntry { f(); } catch {}',
    'try {\n  f();\n  // ignore: kept as it is\n} catch {}',
    'p.catch(() => undefined); // ignore: unknown, kept as it is',
    '// ignore: the tab is gone\np.catch(() => undefined);',
    'p\n  .then(a)\n  // ignore: shown again on the next change\n  .catch(() => {});',
    'p.catch(() => {\n  /** ignore: nothing to undo */\n});',
    // Right above the statement that holds it.
    'function f() {\n  // ignore: the tab is gone\n  return ok\n    ? p.catch(() => undefined)\n    : q;\n}',
  ],
  invalid: [
    { code: 'try { f(); } catch {}', errors: silent },
    { code: 'try { f(); } catch (error) { log("failed"); }', errors: silent },
    // A throw in a nested function does not pass the error on.
    { code: 'try { f(); } catch { const g = () => { throw 1; }; }', errors: silent },
    // A comment that does not say `ignore:` is not enough.
    { code: 'try { f(); } catch {\n  // already gone\n}', errors: silent },
    { code: 'p.catch(() => undefined);', errors: silent },
    { code: 'p.catch(() => {});', errors: silent },
    { code: 'p.catch((_error) => null);', errors: silent },
    { code: 'p.catch(function () { return false; });', errors: silent },
    { code: 'p.catch(() => []);', errors: silent },
    { code: 'p.catch(() => ({ ok: false, reason: "x" }));', errors: silent },
    { code: 'p.catch(() => -1);', errors: silent },
    { code: 'p.catch(() => FALLBACK);', errors: silent },
    { code: 'p.catch(() => `none`);', errors: silent },
    { code: 'p.catch(() => undefined as string | undefined);', errors: silent },
    // A comment two lines away does not count.
    { code: '// ignore: far away\n\np.catch(() => undefined);', errors: silent },
  ],
});

const logIds = (messageId, count = 1) => Array.from({ length: count }, () => ({ messageId }));

tester.run('log-ids', plugin.rules['log-ids'], {
  valid: [
    "log('list-error', { list: list.id, message: 'TypeError' });",
    "deps.log('list-pack-waiting', { list: list.id, place, member: blocked.member });",
    "this.deps.log('restore', { node: nodeId, window: 3, windowNode: 'w' });",
    "logUnlessPrivate(windowId, 'tab-moved', { tab: tabId, window: windowId });",
    "log('tab-created', { tab: tab.id, openerTab: tab.openerTabId });",
    // Counts under a count's name; ids under the plural.
    "log('save-close-others', { tabCount: closed.length, nodes: closed });",
    "log('list-events-ahead', { list: list.id, count: held.length });",
    // A parameter's pattern names what it reads.
    "log('apply-groups', { create: plan.map(({ groupNodeId, tabIds }) => ({ node: groupNodeId, tabs: tabIds })) });",
    // Not the diagnostic log.
    "console.log('x', { nodeId: id.slice(0, 8) });",
    "notify('x', { nodeId: id.slice(0, 8) });",
    // A slice that does not shorten an id.
    "log('windows-closed', { nodes: closed.slice(1) });",
    // Text that is no id, and a capped list.
    "log('x', { message: String(error).slice(0, 200) });",
    "log('x', { tabs: tabIds.slice(0, 20) });",
    "log('x', { extra: { text: text.slice(-5) } });",
    "log('x', { reason: error.message.substring(0, 80) });",
    // Not the diagnostic log.
    "Math.log('x', { tabs: list.length });",
    // Another object's `add` is not the diagnostic log.
    "set.add('x', { nodeId: id.slice(0, 8) });",
    "this.add('x', { nodeId: 1 });",
    // Data held in a const that is clean; a helper's result is not looked at.
    "const data = { node: nodeId, tabCount: 3 }; log('x', data);",
    "log('view', describeMessage(message));",
    // Counts under the count's names; a name that is no kind.
    "log('x', { tabCount: n + 1, count });",
    "log('x', { ids: 3, id: tab.id, valid: 1 });",
  ],
  invalid: [
    { code: "log('list-error', { list: list.id.slice(0, 8) });", errors: logIds('short') },
    { code: "deps.log('x', { member: m.substring(0, 8) });", errors: logIds('short') },
    {
      code: "this.log('x', { listId: id, nodeIds: ids, windowId: 3 });",
      errors: logIds('name', 3),
    },
    {
      code: "log('x', { ...(a ? { groupNodeId: g } : {}) });",
      errors: logIds('name'),
    },
    {
      code: "log('x', { create: plan.map((p) => ({ tabIds: p.tabs })) });",
      errors: logIds('name'),
    },
    {
      code: "log('x', { tabs: closed.length, windows: set.size, nodes: 2 });",
      errors: logIds('count', 3),
    },
    // Other ways to shorten.
    { code: "log('x', { node: id.slice(-8) });", errors: logIds('short') },
    { code: "log('x', { node: id.slice(2, 10) });", errors: logIds('short') },
    { code: "log('x', { node: id.split('-')[0] });", errors: logIds('short') },
    { code: "log('x', { node: short(id) });", errors: logIds('short') },
    { code: "log('x', { openerTab: ids.shortId(tab) });", errors: logIds('short') },
    { code: "log('x', { nodes: ids.map((id) => id.slice(0, 8)) });", errors: logIds('short') },
    { code: "log('x', id.slice(0, 8));", errors: logIds('short') },
    // A shortened id is not text: under `id`, `parent`, in a text field's template, as one string.
    { code: "log('x', { id: node.id.slice(0, 8) });", errors: logIds('short') },
    { code: "log('x', { parent: parentId.slice(0, 8) });", errors: logIds('short') },
    { code: "log('x', { message: `closed ${tab.id.slice(0, 8)}` });", errors: logIds('short') },
    { code: "log('x', { nodes: id.slice(0, 8) });", errors: logIds('short') },
    { code: "log('x', { other: value.slice(0, 8) });", errors: logIds('short') },
    // The log through other objects.
    { code: "bg.log('x', { node: id.slice(0, 8) });", errors: logIds('short') },
    { code: "this.bg.log('x', { nodeId });", errors: logIds('name') },
    { code: "const d = deps; d.log('x', { tabs: closed.length });", errors: logIds('count') },
    // Data that is not written in the call.
    {
      code: "const data = { nodeId, list: l.slice(0, 4) }; log('x', data);",
      errors: logIds('name').concat(logIds('short')),
    },
    { code: "const data = { tabs: n }; log('x', { ...data });", errors: logIds('count') },
    // A count that is not `.length`.
    { code: "log('x', { tabs: count });", errors: logIds('count') },
    { code: "log('x', { tabs: closed.length + 1 });", errors: logIds('count') },
    { code: "log('x', { windows: Math.max(a, b) });", errors: logIds('count') },
    // The log's other way in, and other spellings of "id".
    { code: "diagnostics.add('x', { nodeId });", errors: logIds('name') },
    { code: "this.diagnostics.add('x', { node: id.slice(0, 8) });", errors: logIds('short') },
    { code: "log('x', { tabID: 1, node_id: 2, ['listId']: 3 });", errors: logIds('name', 3) },
  ],
});

const restricted = builtinRules.get('no-restricted-syntax');
tester.run('JSON.parse cast', restricted, {
  valid: [
    {
      code: 'const value: unknown = JSON.parse(text);',
      options: [JSON_PARSE_CAST],
    },
    { code: 'const value = parseAs(text, isThing);', options: [JSON_PARSE_CAST] },
    { code: 'const value = other.parse(text) as Thing;', options: [JSON_PARSE_CAST] },
  ],
  invalid: [
    {
      code: 'const value = JSON.parse(text) as Thing;',
      options: [JSON_PARSE_CAST],
      errors: [{ message: JSON_PARSE_CAST.message }],
    },
    {
      code: 'const value = <Thing>JSON.parse(text);',
      options: [JSON_PARSE_CAST],
      errors: [{ message: JSON_PARSE_CAST.message }],
    },
  ],
});

tester.run('shared state written whole', restricted, {
  valid: [
    {
      code: 'await editValue(listStatusSetting, (now) => ({ ...now, [id]: to }));',
      options: [SHARED_SET_VALUE],
    },
    { code: 'await listStatusSetting.getValue();', options: [SHARED_SET_VALUE] },
    // A value with one writer and no parts.
    { code: 'await defaultListSetting.setValue(id);', options: [SHARED_SET_VALUE] },
  ],
  invalid: [
    'listsSetting',
    'listStatusSetting',
    'listsRekeyedSetting',
    'backupCleanupsSetting',
    'listJoinsSetting',
    'listRequestsSetting',
    'removedDevicesSetting',
    'listDeletionAsksSetting',
    'settingsTimes',
    'settingsWaiting',
    'settingsRefused',
    'syncStatusSetting',
  ].map((item) => ({
    code: `await ${item}.setValue(next);`,
    options: [SHARED_SET_VALUE],
    errors: [{ message: SHARED_SET_VALUE.message }],
  })),
});

// Type-aware: the key's type decides.
const typed = new RuleTester({
  languageOptions: {
    parser: ts.parser,
    parserOptions: {
      projectService: { allowDefaultProject: ['*.ts'] },
      tsconfigRootDir: import.meta.dirname,
    },
  },
});
const head = [
  'declare const table: Record<string, number>;',
  'declare const key: string;',
  "type Id = string & { readonly __brand: 'Id' };",
  'declare const id: Id;',
  "declare const known: 'a' | 'b';",
  'declare const list: number[];',
  'declare const map: Map<string, number>;',
  'declare const text: string;',
  'declare const ok: boolean;',
  '',
].join('\n');
const at = (code) => ({ code: head + code, filename: 'file.ts' });
const bad = (code) => ({ ...at(code), errors: [{ messageId: 'lookup' }] });

typed.run('no-string-key-lookup', plugin.rules['no-string-key-lookup'], {
  valid: [
    // Keys that cannot be any name.
    at('table[known];'),
    at("table['a'];"),
    at('table[id];'),
    at('table[id] = 1;'),
    at('list[0];'),
    at('text[0];'),
    at('map.get(key);'),
    at('id in table;'),
    at('key in Object.prototype;'),
    at('function f<K extends keyof typeof table & string>(k: K) { return table[k]; }'),
    // Right behind Object.hasOwn on the same object and key.
    at('Object.hasOwn(table, key) && table[key];'),
    at('Object.hasOwn(table, key) ? table[key] : undefined;'),
    at('if (Object.hasOwn(table, key)) { table[key] = 2; }'),
    at('if (ok && Object.hasOwn(table, key)) table[key];'),
    at('for (const k of [key]) { if (!Object.hasOwn(table, k)) continue; table[k] = 1; }'),
    at('function f() { if (ok || !Object.hasOwn(table, key)) return; return table[key]; }'),
    // Not a computed lookup.
    at('table.key;'),
  ],
  invalid: [
    bad('table[key];'),
    bad('table[key] = 1;'),
    bad('key in table;'),
    bad('table[`x-${key}`];'),
    bad('declare const either: string | number;\ntable[either];'),
    // A check of another object or key, or one that does not hold where the lookup is.
    bad('declare const other: Record<string, number>;\nObject.hasOwn(other, key) && table[key];'),
    bad('declare const k2: string;\nObject.hasOwn(table, k2) && table[key];'),
    bad('table[key] && Object.hasOwn(table, key);'),
    bad('Object.hasOwn(table, key) ? 0 : table[key];'),
    bad('if (Object.hasOwn(table, key)) {} else { table[key]; }'),
    bad('Object.hasOwn(table, key) || table[key];'),
    bad('function f() { table[key]; if (!Object.hasOwn(table, key)) return; }'),
    bad('function f() { if (!Object.hasOwn(table, key)) log(); table[key]; }'),
    bad('function f() { if (ok && !Object.hasOwn(table, key)) return; table[key]; }'),
  ],
});
