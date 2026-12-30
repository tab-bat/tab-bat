import { describe, expect, it } from 'vitest';
import { allowsUnsigned, devEditionProfiles, profileEntries } from './firefox-profiles';

const OLD = `[General]
StartWithLastProfile=1

[Profile0]
Name=default
IsRelative=1
Path=Profiles/a1.default
Default=1

[Profile1]
Name=dev-edition-default
IsRelative=1
Path=Profiles/b2.dev-edition-default
`;

// With Firefox's profile manager: one entry for the group, its Path the profile used last.
const MANAGED = `[Profile0]
Name=default
Path=Profiles/a1.default
Default=1

[BackgroundTasksProfiles]
MozillaBackgroundTask-1-backgroundupdate=x.MozillaBackgroundTask

[Profile1]
Name=dev-edition-default
IsRelative=1
Path=Profiles/c3.Profile 1
StoreID=73d9a780
ShowSelector=1
`;

describe('devEditionProfiles', () => {
  it('reads the profile sections only', () => {
    expect(profileEntries(MANAGED)).toEqual([
      { name: 'default', path: 'Profiles/a1.default' },
      { name: 'dev-edition-default', path: 'Profiles/c3.Profile 1', storeId: '73d9a780' },
    ]);
  });

  it('finds the one profile of a Developer Edition without the profile manager', () => {
    expect(devEditionProfiles(OLD, () => undefined)).toEqual(['Profiles/b2.dev-edition-default']);
  });

  it('finds every profile of the group, not only the one used last', () => {
    const groups = (id: string) =>
      id === '73d9a780'
        ? ['Profiles\\b2.dev-edition-default', 'Profiles\\c3.Profile 1']
        : undefined;
    expect(devEditionProfiles(MANAGED, groups)).toEqual([
      'Profiles/b2.dev-edition-default',
      'Profiles/c3.Profile 1',
    ]);
  });

  it('still finds the profile used last when the group cannot be read', () => {
    expect(devEditionProfiles(MANAGED, () => undefined)).toEqual(['Profiles/c3.Profile 1']);
  });

  it('leaves the ordinary Firefox alone', () => {
    expect(devEditionProfiles(OLD.replace(/dev-edition-default/g, 'other'), () => [])).toEqual([]);
  });
});

describe('allowsUnsigned', () => {
  const pref = (value: boolean) => `user_pref("xpinstall.signatures.required", ${value});`;

  it('only with the setting off in this profile', () => {
    expect(allowsUnsigned([`user_pref("a.b", 1);\r\n${pref(false)}\r\n`, ''])).toBe(true);
    expect(allowsUnsigned([pref(true), ''])).toBe(false);
    expect(allowsUnsigned(['', ''])).toBe(false);
    expect(allowsUnsigned([`// ${pref(false)}`, ''])).toBe(false);
  });

  it('user.js counts over prefs.js', () => {
    expect(allowsUnsigned([pref(true), pref(false)])).toBe(true);
    expect(allowsUnsigned([pref(false), pref(true)])).toBe(false);
  });
});
