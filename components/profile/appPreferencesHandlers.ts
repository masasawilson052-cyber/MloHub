import type { Language } from '../../context/LanguageContext';
import type { ThemeMode } from '../../theme/palettes';

export function createAppPreferencesHandlers(deps: {
  setLanguage: (_lang: Language) => void;
  setMode: (_mode: ThemeMode) => void;
}) {
  return {
    onSelectLanguage: (lang: Language) => {
      deps.setLanguage(lang);
    },
    onSelectAppearance: (nextMode: ThemeMode) => {
      deps.setMode(nextMode);
    },
  };
}
