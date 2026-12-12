import { describe, expect, it } from 'vitest';
import { settingsSyncConfig } from './background/settings-sync';
import {
  defaultShown,
  isDefaultChoice,
  isDefaultValue,
  SETTING_DEFAULTS,
  type DefaultedSetting,
} from './setting-defaults';
import {
  arrangeTabStripSetting,
  backupIntervalSetting,
  clickModeSetting,
  OPEN_WARNING_DEFAULT,
  privateCloseSetting,
  privateMoveNoAskSetting,
  syncSetting,
} from './settings';
import { profileOf } from './profile';

const settings = Object.keys(SETTING_DEFAULTS) as DefaultedSetting[];

describe('the defaults the settings page shows', () => {
  it('are the stored items’ own fallbacks, for every setting', () => {
    for (const setting of settings) {
      const { item } = SETTING_DEFAULTS[setting] as { item: { fallback: unknown } };
      const shown = defaultShown(setting);
      const value = shown.kind === 'switch' ? shown.on : shown.value;
      if (setting === 'privateClose') {
        expect(value).toBe(item.fallback === 'ask');
      } else if (setting === 'privateMoveAsk' || setting === 'privateLeaveAsk') {
        expect(value).toBe(!item.fallback);
      } else if (setting === 'settingsSyncOwn') {
        expect(value).toBe(settingsSyncConfig.fallback.own ?? false);
      } else if (setting === 'profileShow') {
        expect(value).toBe(profileOf(item.fallback).show);
      } else if (setting === 'encryption') {
        expect(value).toBe(syncSetting.fallback.encryption);
      } else {
        expect(value, setting).toBe(item.fallback);
      }
    }
  });

  it('shows each kind as it is set', () => {
    expect(defaultShown('clickMode')).toEqual({ kind: 'choice', value: 'double' });
    expect(defaultShown('openWarning')).toEqual({ kind: 'number', value: OPEN_WARNING_DEFAULT });
    expect(defaultShown('backupInterval')).toEqual({
      kind: 'choice',
      value: backupIntervalSetting.fallback,
    });
    expect(defaultShown('autostart')).toEqual({ kind: 'switch', on: true });
  });

  it('turns the stored "do not ask" into the switch that asks', () => {
    expect(privateMoveNoAskSetting.fallback).toBe(false);
    expect(defaultShown('privateMoveAsk')).toEqual({ kind: 'switch', on: true });
    expect(privateCloseSetting.fallback).toBe('discard');
    expect(defaultShown('privateClose')).toEqual({ kind: 'switch', on: false });
  });

  it('marks only the default among the choices', () => {
    expect(isDefaultChoice('clickMode', clickModeSetting.fallback)).toBe(true);
    expect(isDefaultChoice('clickMode', 'single')).toBe(false);
    expect(isDefaultChoice('newTabBelow', false)).toBe(true);
    // A switch has no choice to mark.
    expect(isDefaultChoice('autostart', true)).toBe(false);
  });

  it('knows the default value of a switch, a choice and a number', () => {
    expect(isDefaultValue('autostart', true)).toBe(true);
    expect(isDefaultValue('autostart', false)).toBe(false);
    expect(isDefaultValue('arrangeTabStrip', arrangeTabStripSetting.fallback)).toBe(true);
    expect(isDefaultValue('arrangeTabStrip', !arrangeTabStripSetting.fallback)).toBe(false);
    expect(isDefaultValue('privateClose', false)).toBe(true);
    expect(isDefaultValue('clickMode', 'double')).toBe(true);
    expect(isDefaultValue('clickMode', 'single')).toBe(false);
    expect(isDefaultValue('openWarning', OPEN_WARNING_DEFAULT)).toBe(true);
  });
});
