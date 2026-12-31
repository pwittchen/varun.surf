package surf.varun.core.domain

import com.google.common.truth.Truth.assertThat
import com.google.common.truth.Truth.assertWithMessage
import org.junit.Test
import surf.varun.core.model.AppLanguage
import java.io.File

/** A language has to be added in several places; these find the forgotten one. */
class LanguagesTest {
    private val android = File("../..").canonicalFile

    @Test
    fun coversEveryLanguageOfTheWebsite() {
        val source = File(android, "../src/frontend/js/common/languages.js").readText()
        val website = Regex("\\{code: '([\\w-]+)', name: '([^']+)', flag: '([^']+)'").findAll(source).map { it.destructured.toList() }.toList()
        assertThat(AppLanguage.entries.map { listOf(it.code, it.nativeName, it.flag) }).containsExactlyElementsIn(website)
    }

    @Test
    fun everyModuleWithStringsHasEveryLanguage() {
        val translated = android.walk()
            .onEnter { it.name != "build" && !it.name.startsWith(".") }
            .filter { it.path.endsWith("src/main/res/values/strings.xml") }
            .map { it.parentFile.parentFile }
            .toList()
        assertThat(translated).isNotEmpty()
        val qualifiers = AppLanguage.entries.minus(AppLanguage.ENGLISH).map { it.tag.replace("-", "-r") } + "nn"
        translated.forEach { res ->
            val missing = qualifiers.filterNot { File(res, "values-$it/strings.xml").exists() }
            assertWithMessage(res.path).that(missing).isEmpty()
        }
    }

    @Test
    fun systemLanguagePickerOffersEveryLanguage() {
        val config = File(android, "app/src/main/res/xml/locales_config.xml").readText()
        val tags = Regex("<locale android:name=\"([\\w-]+)\"").findAll(config).map { it.groupValues[1] }.toList()
        assertThat(tags).containsExactlyElementsIn(AppLanguage.entries.map { it.tag })
    }

    @Test
    fun countriesAreNamedInEveryLanguage() {
        assertThat(CountryNames.BY_LANGUAGE.keys).containsExactlyElementsIn(AppLanguage.entries.minus(AppLanguage.ENGLISH).map { it.code })
        val names = CountryNames.BY_LANGUAGE.values.map { it.keys }.distinct()
        assertThat(names).hasSize(1)
        names.single().forEach { assertThat(Countries.of(it).flag).isNotEmpty() }
    }

    @Test
    fun tagsResolveWhateverTheRegion() {
        assertThat(AppLanguage.fromTag("de-AT")).isEqualTo(AppLanguage.GERMAN)
        listOf("pt", "pt-PT", "pt-AO").forEach { assertThat(AppLanguage.fromTag(it)).isEqualTo(AppLanguage.PORTUGUESE) }
        listOf("pt-BR", "pt_BR", "pt-BR-u-mu-celsius").forEach {
            assertThat(AppLanguage.fromTag(it)).isEqualTo(AppLanguage.BRAZILIAN_PORTUGUESE)
        }
        listOf("no", "nb-NO", "nn-NO").forEach { assertThat(AppLanguage.fromTag(it)).isEqualTo(AppLanguage.NORWEGIAN) }
        listOf("fi", "", null).forEach { assertThat(AppLanguage.fromTag(it)).isNull() }
    }
}
