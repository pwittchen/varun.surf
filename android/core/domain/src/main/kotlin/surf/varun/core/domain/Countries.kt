package surf.varun.core.domain

/**
 * Countries as the server names them (English), with the ISO code the web carries in
 * `flags.js` and, through [CountryNames], their names in every app language.
 */
object Countries {
    data class Country(val name: String, val iso: String) {
        /** Regional-indicator flag emoji built from the ISO code. */
        val flag: String
            get() = iso.uppercase().map { Character.toChars(0x1F1E6 + (it - 'A')).concatToString() }.joinToString("")

        /** The name in [language] (a language code), the English one when there is none. */
        fun localizedName(language: String): String = CountryNames.BY_LANGUAGE[language]?.get(name) ?: name

        /** The name in every language but English. */
        val translations: List<String>
            get() = CountryNames.BY_LANGUAGE.values.mapNotNull { it[name] }.distinct()
    }

    private val ALL = listOf(
        Country("Poland", "PL"), Country("Czech Republic", "CZ"),
        Country("Austria", "AT"), Country("Belgium", "BE"),
        Country("Switzerland", "CH"), Country("Latvia", "LV"),
        Country("Lithuania", "LT"), Country("Estonia", "EE"),
        Country("Denmark", "DK"), Country("Sweden", "SE"),
        Country("Norway", "NO"), Country("Iceland", "IS"),
        Country("Spain", "ES"), Country("Portugal", "PT"),
        Country("Italy", "IT"), Country("Greece", "GR"),
        Country("France", "FR"), Country("Germany", "DE"),
        Country("Netherlands", "NL"), Country("Croatia", "HR"),
        Country("Slovenia", "SI"), Country("Serbia", "RS"),
        Country("Montenegro", "ME"), Country("Albania", "AL"),
        Country("Macedonia", "MK"), Country("Bulgaria", "BG"),
        Country("Romania", "RO"), Country("Malta", "MT"),
        Country("Ireland", "IE"), Country("United Kingdom", "GB"),
        Country("UK", "GB"), Country("Turkey", "TR"),
        Country("Morocco", "MA"), Country("Egypt", "EG"),
        Country("Cape Verde", "CV"), Country("Mauritius", "MU"),
        Country("Madagascar", "MG"),
        Country("Brazil", "BR"), Country("Peru", "PE"),
        Country("Chile", "CL"), Country("USA", "US"),
        Country("Namibia", "NA"), Country("Mexico", "MX"),
        Country("Costa Rica", "CR"), Country("South Africa", "ZA"),
        Country("Tanzania", "TZ"), Country("Sri Lanka", "LK"),
        Country("Vietnam", "VN"), Country("Turks and Caicos", "TC"),
        Country("Philippines", "PH"), Country("Thailand", "TH"),
        Country("Indonesia", "ID"), Country("Taiwan", "TW"),
        Country("India", "IN"), Country("Oman", "OM"),
        Country("United Arab Emirates", "AE"),
        Country("Canada", "CA"), Country("Dominican Republic", "DO"),
        Country("Aruba", "AW"), Country("Colombia", "CO"),
        Country("Venezuela", "VE"), Country("Ecuador", "EC"),
        Country("Argentina", "AR"), Country("Australia", "AU"),
    ).associateBy { it.name }

    /** Known country, or one built from the server's name when the app predates it. */
    fun of(name: String): Country = ALL[name] ?: Country(name, "")

    /**
     * Country from the slug the web uses in `/country/{name}` URLs: lowercased with
     * spaces as hyphens ("czech-republic"), matched leniently.
     */
    fun fromSlug(slug: String, known: Collection<String>): String? {
        val normalized = slug.trim().lowercase().replace('_', '-').replace(' ', '-')
        return known.firstOrNull { slugOf(it) == normalized }
    }

    fun slugOf(name: String): String = name.trim().lowercase().replace(Regex("\\s+"), "-")
}
