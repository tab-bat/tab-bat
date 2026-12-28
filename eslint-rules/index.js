/**
 * Tab-Bat's own lint rules (CONTRIBUTING.md, "Rules that follow"), used by `eslint.config.js`
 * and `server/eslint.config.js`.
 */
import logIds from './log-ids.js';
import noLateCurrentTarget from './no-late-current-target.js';
import noSilentCatch from './no-silent-catch.js';
import noStringKeyLookup from './no-string-key-lookup.js';

export default {
  meta: { name: 'tab-bat' },
  rules: {
    'log-ids': logIds,
    'no-late-current-target': noLateCurrentTarget,
    'no-silent-catch': noSilentCatch,
    'no-string-key-lookup': noStringKeyLookup,
  },
};

/**
 * For `no-restricted-syntax`: `JSON.parse(...) as T` takes outside data on trust (rule 4).
 * `const value: unknown = JSON.parse(...)` with a guard, or `parseAs`, check it instead.
 */
export const JSON_PARSE_CAST = {
  selector:
    ':matches(TSAsExpression, TSTypeAssertion) > CallExpression.expression[callee.object.name="JSON"][callee.property.name="parse"]',
  message: 'Use parseAs(text, guard) from src/lib/guards.ts instead of JSON.parse(...) as T.',
};

/**
 * For `no-restricted-syntax`: state that several steps change (the lists, their status, the
 * marks and requests beside them, the settings' times) is not written back whole, in the
 * background or on a page (rule 1). `editValue(item, (now) => next)` changes it as it is.
 */
export const SHARED_SET_VALUE = {
  selector:
    'CallExpression[callee.property.name="setValue"][callee.object.name=/^(listsSetting|listStatusSetting|listsRekeyedSetting|backupCleanupsSetting|listJoinsSetting|listRequestsSetting|removedDevicesSetting|listDeletionAsksSetting|settingsTimes|settingsWaiting|settingsRefused|syncStatusSetting)$/]',
  message:
    'Shared state is changed by an edit of the value as it is: editValue(item, (now) => next), or ask the background.',
};
