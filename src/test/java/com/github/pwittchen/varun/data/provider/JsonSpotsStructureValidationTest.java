package com.github.pwittchen.varun.data.provider;

import com.github.pwittchen.varun.model.spot.Spot;
import com.google.gson.Gson;
import com.google.gson.reflect.TypeToken;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.core.io.ClassPathResource;

import java.io.InputStreamReader;
import java.io.Reader;
import java.lang.reflect.Type;
import java.util.List;

import static com.google.common.truth.Truth.assertThat;
import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;

class JsonSpotsStructureValidationTest {

    private Gson gson;

    @BeforeEach
    void setUp() {
        gson = new Gson();
    }

    @Test
    void shouldSuccessfullyParseValidSpotsJsonFile() {
        assertDoesNotThrow(() -> {
            try (Reader reader = new InputStreamReader(new ClassPathResource("spots.json").getInputStream())) {
                Type listType = new TypeToken<List<Spot>>() {}.getType();
                List<Spot> spots = gson.fromJson(reader, listType);
                assertThat(spots).isNotNull();
                assertThat(spots).isNotEmpty();
            }
        });
    }

    @Test
    void shouldValidateAllSpotsHaveRequiredFields() throws Exception {
        try (Reader reader = new InputStreamReader(new ClassPathResource("spots.json").getInputStream())) {
            Type listType = new TypeToken<List<Spot>>() {}.getType();
            List<Spot> spots = gson.fromJson(reader, listType);

            for (int i = 0; i < spots.size(); i++) {
                Spot spot = spots.get(i);
                String spotIdentifier = "Spot at index " + i + (spot.name() != null ? " (" + spot.name() + ")" : "");

                // Validate required string fields are not null
                assertThat(spot.name()).isNotNull();
                assertThat(spot.country()).isNotNull();
                assertThat(spot.windguruUrl()).isNotNull();
                assertThat(spot.windfinderUrl()).isNotNull();
                assertThat(spot.webcamUrl()).isNotNull();
                assertThat(spot.locationUrl()).isNotNull();
            }
        }
    }

    @Test
    void shouldValidateAllSpotsHaveNonEmptyRequiredFields() throws Exception {
        try (Reader reader = new InputStreamReader(new ClassPathResource("spots.json").getInputStream())) {
            Type listType = new TypeToken<List<Spot>>() {}.getType();
            List<Spot> spots = gson.fromJson(reader, listType);

            for (Spot spot : spots) {
                // Validate required string fields are not empty (allow empty for optional fields)
                assertThat(spot.name()).isNotEmpty();
                assertThat(spot.country()).isNotEmpty();
                // windguruUrl can be empty if windguruFallbackUrl is provided
                if (spot.windguruUrl() == null || spot.windguruUrl().isEmpty()) {
                    assertThat(spot.windguruFallbackUrl()).isNotEmpty();
                }
            }
        }
    }

    @Test
    void shouldValidateWindguruUrlFormat() throws Exception {
        try (Reader reader = new InputStreamReader(new ClassPathResource("spots.json").getInputStream())) {
            Type listType = new TypeToken<List<Spot>>() {}.getType();
            List<Spot> spots = gson.fromJson(reader, listType);

            for (Spot spot : spots) {
                // windguruUrl can be empty if windguruFallbackUrl is provided
                if (spot.windguruUrl() != null && !spot.windguruUrl().isEmpty()) {
                    // Validate windguruUrl format
                    assertThat(spot.windguruUrl()).startsWith("https://www.windguru.cz/");

                    // Validate wgId can be extracted (i.e., URL ends with a number)
                    String[] parts = spot.windguruUrl().split("/");
                    String lastPart = parts[parts.length - 1];
                    assertThat(lastPart).matches("\\d+");
                } else {
                    // If windguruUrl is empty, windguruFallbackUrl must be valid
                    assertThat(spot.windguruFallbackUrl()).startsWith("https://www.windguru.cz/");
                    String[] parts = spot.windguruFallbackUrl().split("/");
                    String lastPart = parts[parts.length - 1];
                    assertThat(lastPart).matches("\\d+");
                }
            }
        }
    }

    @Test
    void shouldValidateWgIdExtraction() throws Exception {
        try (Reader reader = new InputStreamReader(new ClassPathResource("spots.json").getInputStream())) {
            Type listType = new TypeToken<List<Spot>>() {}.getType();
            List<Spot> spots = gson.fromJson(reader, listType);

            for (int i = 0; i < spots.size(); i++) {
                Spot spot = spots.get(i);

                // Validate wgId can be extracted and is positive
                int wgId = spot.wgId();
                assertThat(wgId).isGreaterThan(0);
            }
        }
    }

    @Test
    void shouldValidateJsonIsArrayAtRoot() throws Exception {
        try (Reader reader = new InputStreamReader(new ClassPathResource("spots.json").getInputStream())) {
            // This test ensures the root element is an array
            Type listType = new TypeToken<List<Spot>>() {}.getType();
            List<Spot> spots = gson.fromJson(reader, listType);

            assertThat(spots).isNotNull();
            assertThat(spots).isInstanceOf(List.class);
        }
    }

    @Test
    void shouldValidateNoDuplicateSpotNames() throws Exception {
        try (Reader reader = new InputStreamReader(new ClassPathResource("spots.json").getInputStream())) {
            Type listType = new TypeToken<List<Spot>>() {}.getType();
            List<Spot> spots = gson.fromJson(reader, listType);

            List<String> names = spots.stream().map(Spot::name).toList();
            List<String> uniqueNames = names.stream().distinct().toList();

            assertThat(names.size()).isEqualTo(uniqueNames.size());
        }
    }

    @Test
    void shouldValidateNoDuplicateWindguruUrls() throws Exception {
        try (Reader reader = new InputStreamReader(new ClassPathResource("spots.json").getInputStream())) {
            Type listType = new TypeToken<List<Spot>>() {}.getType();
            List<Spot> spots = gson.fromJson(reader, listType);

            // an empty windguruUrl is not a URL — those spots share a forecast point with a
            // neighbour and carry it in windguruFallbackUrl instead (see shouldValidateNoDuplicateWgIds)
            List<String> urls = spots.stream()
                    .map(Spot::windguruUrl)
                    .filter(url -> url != null && !url.isEmpty())
                    .toList();
            List<String> uniqueUrls = urls.stream().distinct().toList();

            assertThat(urls.size()).isEqualTo(uniqueUrls.size());
        }
    }

    @Test
    void shouldValidateNoDuplicateWgIds() throws Exception {
        try (Reader reader = new InputStreamReader(new ClassPathResource("spots.json").getInputStream())) {
            Type listType = new TypeToken<List<Spot>>() {}.getType();
            List<Spot> spots = gson.fromJson(reader, listType);

            // wgId is the public identifier: it routes /api/v1/spots/{id}, /llms/spots/{wgId}.md
            // and every in-memory cache, so it has to be unique even when two spots share a
            // Windguru forecast point
            List<Integer> ids = spots.stream().map(Spot::wgId).toList();
            List<Integer> uniqueIds = ids.stream().distinct().toList();

            assertThat(ids.size()).isEqualTo(uniqueIds.size());
        }
    }

    @Test
    void shouldValidateDescriptionsAreKeptOutOfSpotsJson() throws Exception {
        try (Reader reader = new InputStreamReader(new ClassPathResource("spots.json").getInputStream())) {
            Type listType = new TypeToken<List<Spot>>() {}.getType();
            List<Spot> spots = gson.fromJson(reader, listType);

            // they live in spot-info/<code>.json and would be silently ignored here
            for (Spot spot : spots) {
                assertThat(spot.spotInfo()).isNull();
                assertThat(spot.spotInfoPL()).isNull();
            }
        }
    }
}
