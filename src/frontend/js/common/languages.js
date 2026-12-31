// ============================================================================
// SUPPORTED LANGUAGES
// The one list every language control, the browser detection and the date
// formatting read. A new language is an entry here plus its dictionary, which
// is registered in translations.js.
// ============================================================================

export const DEFAULT_LANGUAGE = 'en';

// `name` is the language's own name, which is what a reader looks for in a list
// written in a language they may not read, next to the flag of the country it comes
// from. `locale` formats dates and numbers;
// en-GB keeps the 24h clock and day-first dates the forecast tables use.
export const LANGUAGES = [
    {code: 'en', name: 'English', flag: '🇬🇧', locale: 'en-GB'},
    {code: 'pl', name: 'Polski', flag: '🇵🇱', locale: 'pl-PL'},
    {code: 'de', name: 'Deutsch', flag: '🇩🇪', locale: 'de-DE'},
    {code: 'es', name: 'Español', flag: '🇪🇸', locale: 'es-ES'},
    {code: 'pt', name: 'Português', flag: '🇵🇹', locale: 'pt-PT'},
    {code: 'pt-BR', name: 'Português (Brasil)', flag: '🇧🇷', locale: 'pt-BR'},
    {code: 'it', name: 'Italiano', flag: '🇮🇹', locale: 'it-IT'},
    {code: 'fr', name: 'Français', flag: '🇫🇷', locale: 'fr-FR'},
    {code: 'da', name: 'Dansk', flag: '🇩🇰', locale: 'da-DK'},
    {code: 'sv', name: 'Svenska', flag: '🇸🇪', locale: 'sv-SE'},
    {code: 'nl', name: 'Nederlands', flag: '🇳🇱', locale: 'nl-NL'},
    {code: 'cs', name: 'Čeština', flag: '🇨🇿', locale: 'cs-CZ'},
    {code: 'no', name: 'Norsk', flag: '🇳🇴', locale: 'nb-NO'},
    {code: 'el', name: 'Ελληνικά', flag: '🇬🇷', locale: 'el-GR'},
    {code: 'hr', name: 'Hrvatski', flag: '🇭🇷', locale: 'hr-HR'},
    {code: 'et', name: 'Eesti', flag: '🇪🇪', locale: 'et-EE'},
    {code: 'lt', name: 'Lietuvių', flag: '🇱🇹', locale: 'lt-LT'},
    {code: 'lv', name: 'Latviešu', flag: '🇱🇻', locale: 'lv-LV'}
];

// Browsers name Norwegian by its written form, Bokmål or Nynorsk
const ALIASES = {nb: 'no', nn: 'no'};

/**
 * The supported language behind a language tag: the regional variant when there is
 * one ("pt-BR"), otherwise the language whatever its region.
 * @param {string} tag - e.g. "de", "de-AT" or "pt-BR"
 * @returns {string} Language code, English when the language is not supported
 */
export function resolveLanguage(tag) {
    const [primary, region] = (tag || '').toLowerCase().split(/[-_]/);
    const variant = LANGUAGES.find(language => language.code.toLowerCase() === `${primary}-${region}`);
    if (variant) {
        return variant.code;
    }
    const code = ALIASES[primary] || primary;
    return LANGUAGES.some(language => language.code === code) ? code : DEFAULT_LANGUAGE;
}
