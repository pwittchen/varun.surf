package surf.varun.core.domain

import surf.varun.core.model.Spot
import java.text.Normalizer

/**
 * Local, instant spot search: name and country, with diacritics folded so "Leba"
 * finds "Łeba". A country is found by its name in any app language, as the reader may type any of
 * them; other than the English one only from the start of a word, so that fifteen names per country
 * don't match every few letters.
 */
object SpotSearch {
    private val MARKS = Regex("\\p{M}+")

    fun fold(text: String): String {
        val replaced = text.lowercase()
            .replace('ł', 'l').replace('đ', 'd').replace('ø', 'o').replace('æ', 'a')
            .replace('ß', 's').replace('ı', 'i')
        return MARKS.replace(Normalizer.normalize(replaced, Normalizer.Form.NFD), "")
    }

    /** @property countryWords the country's translated names, each word preceded by a space */
    data class Entry(val spot: Spot, val haystack: String, val countryWords: String) {
        fun matches(word: String) = haystack.contains(word) || countryWords.contains(" $word")
    }

    data class Index(val entries: List<Entry>)

    fun index(spots: List<Spot>): Index {
        val countryWords = spots.map { it.country }.distinct().associateWith { country ->
            Countries.of(country).translations.joinToString("") { " " + fold(it) }
        }
        return Index(spots.map { Entry(it, fold("${it.name} ${it.country}"), countryWords.getValue(it.country)) })
    }

    /**
     * Spots matching every word of [query]. Name matches rank before country-only
     * matches, prefix matches before infix ones, then alphabetically.
     */
    fun search(index: Index, query: String, limit: Int = Int.MAX_VALUE): List<Spot> {
        val words = fold(query).split(Regex("\\s+")).filter { it.isNotBlank() }
        if (words.isEmpty()) return emptyList()
        return index.entries
            .filter { entry -> words.all(entry::matches) }
            .sortedWith(
                compareBy<Entry> { (spot) ->
                    val name = fold(spot.name)
                    when {
                        name.startsWith(words.first()) -> 0
                        words.all { name.contains(it) } -> 1
                        else -> 2
                    }
                }.thenBy { it.spot.name },
            )
            .take(limit)
            .map { it.spot }
    }
}
