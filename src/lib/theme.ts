import { customColorsSetting, motionSetting, type MotionChoice, themeSetting } from './settings';
import { resolveTheme, type CustomColors, type Theme } from './themes';

/**
 * Applies the colour settings to the page and follows changes: `data-theme` picks the
 * light or dark colours of app.css, inline variables put the preset's and the user's
 * colours on top. Before this runs, the page follows the system (see app.css).
 */
export function followThemeSetting(): void {
  const root = document.documentElement;
  const system = matchMedia('(prefers-color-scheme: dark)');
  let theme: Theme = themeSetting.fallback;
  let custom: CustomColors = customColorsSetting.fallback;
  let applied: string[] = [];

  const apply = () => {
    const { base, variables } = resolveTheme(theme, custom, system.matches);
    root.dataset.theme = base;
    for (const variable of applied) root.style.removeProperty(variable);
    for (const [variable, value] of Object.entries(variables)) {
      root.style.setProperty(variable, value);
    }
    applied = Object.keys(variables);
  };

  void Promise.all([themeSetting.getValue(), customColorsSetting.getValue()]).then(
    ([value, colors]) => {
      theme = value;
      custom = colors;
      apply();
    },
  );
  themeSetting.watch((value) => {
    theme = value;
    apply();
  });
  customColorsSetting.watch((colors) => {
    custom = colors;
    apply();
  });
  system.addEventListener('change', apply);
  followMotionSetting();
}

/**
 * Puts `data-motion` (off, short or normal) on the page, which sets the duration of all
 * movements in app.css, and follows the setting and the system's "reduce motion".
 */
function followMotionSetting(): void {
  const root = document.documentElement;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  let choice: MotionChoice = motionSetting.fallback;
  const apply = () => {
    root.dataset.motion = choice === 'system' ? (reduce.matches ? 'off' : 'normal') : choice;
  };
  apply();
  void motionSetting.getValue().then((value) => {
    choice = value;
    apply();
  });
  motionSetting.watch((value) => {
    choice = value;
    apply();
  });
  reduce.addEventListener('change', apply);
}
