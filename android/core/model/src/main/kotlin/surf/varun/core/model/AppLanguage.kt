package surf.varun.core.model

/**
 * The languages of the app, the same as the website's: keep in sync with
 * `src/frontend/js/common/languages.js`. A new one also needs `values-<tag>/strings.xml` in every
 * module (`values-pt-rBR` for a tag with a region), an entry in `locales_config.xml` and `localeFilters`, and its country names.
 *
 * @property code what the backend calls the language, e.g. when asked for an AI analysis
 * @property nativeName the language's own name, which is what a reader looks for in a list
 * written in a language they may not read
 * @property tag what Android calls it: the resource qualifier and the per-app locale
 */
enum class AppLanguage(val code: String, val nativeName: String, val flag: String, val tag: String = code) {
    ENGLISH("en", "English", "🇬🇧"),
    POLISH("pl", "Polski", "🇵🇱"),
    GERMAN("de", "Deutsch", "🇩🇪"),
    SPANISH("es", "Español", "🇪🇸"),
    PORTUGUESE("pt", "Português", "🇵🇹"),
    BRAZILIAN_PORTUGUESE("pt-BR", "Português (Brasil)", "🇧🇷"),
    ITALIAN("it", "Italiano", "🇮🇹"),
    FRENCH("fr", "Français", "🇫🇷"),
    DANISH("da", "Dansk", "🇩🇰"),
    SWEDISH("sv", "Svenska", "🇸🇪"),
    DUTCH("nl", "Nederlands", "🇳🇱"),
    CZECH("cs", "Čeština", "🇨🇿"),
    NORWEGIAN("no", "Norsk", "🇳🇴", tag = "nb"),
    GREEK("el", "Ελληνικά", "🇬🇷"),
    CROATIAN("hr", "Hrvatski", "🇭🇷"),
    ESTONIAN("et", "Eesti", "🇪🇪"),
    LITHUANIAN("lt", "Lietuvių", "🇱🇹"),
    LATVIAN("lv", "Latviešu", "🇱🇻"),
    ;

    companion object {
        /** Norwegian Nynorsk readers get the Bokmål strings. */
        private val ALIASES = mapOf("nn" to NORWEGIAN)

        /**
         * The language behind a tag: the regional variant when there is one ("pt-BR"), otherwise the
         * language whatever its region ("de-AT"); null when it isn't supported.
         */
        fun fromTag(tag: String?): AppLanguage? {
            val subtags = tag.orEmpty().lowercase().split('-', '_')
            val primary = subtags.first()
            val variant = subtags.take(2).joinToString("-")
            return entries.firstOrNull { it.tag.equals(variant, ignoreCase = true) }
                ?: entries.firstOrNull { it.code == primary || it.tag == primary }
                ?: ALIASES[primary]
        }
    }
}
