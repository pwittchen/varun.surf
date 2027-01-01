package com.github.pwittchen.varun.data.provider;

import com.github.pwittchen.varun.data.spots.JsonSpotsDataProvider;
import com.github.pwittchen.varun.data.spots.SpotInfoTranslations;
import com.github.pwittchen.varun.data.spots.SpotSlugs;
import com.github.pwittchen.varun.model.spot.Spot;
import com.google.gson.Gson;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import java.util.List;

import static com.google.common.truth.Truth.assertThat;

class SpotSlugsTest {

    private final Gson gson = new Gson();

    @ParameterizedTest
    @CsvSource(delimiter = '|', value = {
            "Jastarnia | jastarnia",
            "Kuźnica | kuznica",
            "Władysławowo | wladyslawowo",
            "Mewia Rewa | mewia-rewa",
            "Rømø (Sønderstrand) | romo-sonderstrand",
            "Straße | strasse",
            "Għadira Bay | ghadira-bay",
            "Alaçatı | alacati",
            "İzmir | izmir",
            "  A / B – C!  | a-b-c",
    })
    void shouldMakeReadableSlug(String name, String slug) {
        assertThat(SpotSlugs.slugify(name)).isEqualTo(slug);
    }

    @Test
    void shouldKeepTheBareNameForTheFirstSpotAndTellTheOthersApart() {
        List<Spot> spots = SpotSlugs.assign(List.of(
                spot("Long Beach", "Poland", 1),
                spot("Long Beach", "Spain", 2),
                spot("Long Beach!", "Spain", 3),
                spot("2000", "Spain", 4)
        ));

        assertThat(spots.stream().map(Spot::slug).toList()).containsExactly(
                "long-beach", "long-beach-spain", "long-beach-spain-spot-3", "2000-spain"
        ).inOrder();
    }

    @Test
    void shouldGiveEverySpotOfTheListItsOwnSlug() throws Exception {
        List<Spot> spots = new JsonSpotsDataProvider(gson, new SpotInfoTranslations(gson))
                .getSpots().collectList().block();

        assertThat(spots).isNotEmpty();
        assertThat(spots.stream().map(Spot::slug).toList()).containsNoDuplicates();
        for (Spot spot : spots) {
            assertThat(spot.slug()).matches("(?!\\d+$)[a-z0-9]+(-[a-z0-9]+)*");
        }
        assertThat(spots.stream().filter(spot -> spot.wgId() == 500760).findFirst().orElseThrow().slug())
                .isEqualTo("jastarnia");
    }

    private Spot spot(String name, String country, int wgId) {
        return gson.fromJson(gson.toJson(java.util.Map.of(
                "name", name, "country", country, "windguruUrl", "https://www.windguru.cz/" + wgId
        )), Spot.class);
    }
}
