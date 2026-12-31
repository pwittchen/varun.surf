package com.github.pwittchen.varun.data.provider;

import com.github.pwittchen.varun.data.spots.JsonSpotsDataProvider;
import com.github.pwittchen.varun.data.spots.SpotInfoTranslations;
import com.github.pwittchen.varun.model.spot.Spot;
import com.github.pwittchen.varun.model.spot.SpotInfo;
import com.github.pwittchen.varun.service.ai.AnalysisLanguage;
import com.google.gson.Gson;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;

import java.util.List;
import java.util.stream.Collectors;

import static com.google.common.truth.Truth.assertThat;
import static com.google.common.truth.Truth.assertWithMessage;

class SpotInfoTranslationsTest {

    private static List<Spot> spots;
    private static SpotInfoTranslations translations;

    @BeforeAll
    static void setUp() throws Exception {
        Gson gson = new Gson();
        translations = new SpotInfoTranslations(gson);
        spots = new JsonSpotsDataProvider(gson, translations).getSpots().collectList().block();
    }

    @ParameterizedTest
    @EnumSource(AnalysisLanguage.class)
    void shouldDescribeEverySpotAndNoOther(AnalysisLanguage language) {
        assertThat(translations.all(language).keySet())
                .isEqualTo(spots.stream().map(Spot::wgId).collect(Collectors.toSet()));
    }

    @ParameterizedTest
    @EnumSource(value = AnalysisLanguage.class, mode = EnumSource.Mode.EXCLUDE, names = "EN")
    void shouldFillEveryFieldTheEnglishDescriptionHas(AnalysisLanguage language) {
        for (Spot spot : spots) {
            String name = language.code() + ": " + spot.name();
            SpotInfo english = spot.spotInfo();
            SpotInfo translated = translations.get(spot, language);
            assertField(name, english.type(), translated.type());
            assertField(name, english.bestWind(), translated.bestWind());
            assertField(name, english.waterTemp(), translated.waterTemp());
            assertField(name, english.experience(), translated.experience());
            assertField(name, english.launch(), translated.launch());
            assertField(name, english.hazards(), translated.hazards());
            assertField(name, english.season(), translated.season());
            assertField(name, english.description(), translated.description());
            assertWithMessage(name).that(translated.description()).isNotEqualTo(english.description());
        }
    }

    @Test
    void shouldFillEveryRequiredFieldInEnglish() {
        // hazards may be empty, but not missing
        for (SpotInfo info : translations.all(AnalysisLanguage.EN).values()) {
            assertThat(info.type()).isNotEmpty();
            assertThat(info.bestWind()).isNotEmpty();
            assertThat(info.waterTemp()).isNotEmpty();
            assertThat(info.experience()).isNotEmpty();
            assertThat(info.launch()).isNotEmpty();
            assertThat(info.hazards()).isNotNull();
            assertThat(info.season()).isNotEmpty();
            assertThat(info.description()).isNotEmpty();
        }
    }

    @Test
    void shouldPutEnglishAndPolishIntoTheSpot() {
        for (Spot spot : spots) {
            assertThat(spot.spotInfo()).isEqualTo(translations.all(AnalysisLanguage.EN).get(spot.wgId()));
            assertThat(spot.spotInfoPL()).isEqualTo(translations.all(AnalysisLanguage.PL).get(spot.wgId()));
        }
    }

    private static void assertField(String name, String english, String translated) {
        assertWithMessage(name).that(translated).isNotNull();
        assertWithMessage(name).that(translated.isBlank()).isEqualTo(english.isBlank());
    }
}
