import { RuleTester } from 'eslint';
import ts from 'typescript-eslint';
import { describe, it } from 'vitest';
import plugin, { JSON_PARSE_CAST } from './index.js';
import { builtinRules } from 'eslint/use-at-your-own-risk';

RuleTester.describe = describe;
RuleTester.it = it;
RuleTester.itOnly = it.only;

const tester = new RuleTester({ languageOptions: { parser: ts.parser } });
const silent = [{ messageId: 'silent' }];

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
