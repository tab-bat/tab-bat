import { applyLanguageChoice } from './i18n/locale';
import { languageSetting, type LanguageChoice } from './settings';

/** Reads the language setting and applies it; call before showing any text. */
export async function loadLanguageSetting(): Promise<LanguageChoice> {
  const choice = await languageSetting.getValue();
  applyLanguageChoice(choice);
  return choice;
}

/**
 * Applies later changes of the language setting. Pages pass `reload`: their texts are
 * rendered already, and loading the page again is the simplest way to show the new ones.
 */
export function followLanguageSetting({ reload }: { reload: boolean }): void {
  languageSetting.watch((choice) => {
    applyLanguageChoice(choice);
    if (reload) location.reload();
  });
}
