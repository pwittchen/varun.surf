package com.github.pwittchen.varun.data.spots;

import com.github.pwittchen.varun.model.spot.Spot;
import com.github.pwittchen.varun.model.spot.SpotInfo;
import com.github.pwittchen.varun.service.ai.AnalysisLanguage;
import com.google.gson.Gson;
import com.google.gson.reflect.TypeToken;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.io.InputStreamReader;
import java.io.Reader;
import java.nio.charset.StandardCharsets;
import java.util.EnumMap;
import java.util.Map;

/**
 * Spot descriptions in the languages of the website. English and Polish are part of
 * spots.json; every other language is a file of its own, {@code spot-info/<code>.json},
 * holding a {@link SpotInfo} per spot id. They are kept out of {@link Spot} because the
 * spots list would carry all of them for every spot, while a reader needs one.
 */
@Component
public class SpotInfoTranslations {
    public static final String RESOURCE_DIRECTORY = "spot-info/";

    private final Map<AnalysisLanguage, Map<Integer, SpotInfo>> translations = new EnumMap<>(AnalysisLanguage.class);

    public SpotInfoTranslations(Gson gson) throws IOException {
        for (AnalysisLanguage language : AnalysisLanguage.values()) {
            if (language == AnalysisLanguage.EN || language == AnalysisLanguage.PL) {
                continue;
            }
            ClassPathResource resource = new ClassPathResource(RESOURCE_DIRECTORY + language.code() + ".json");
            try (Reader reader = new InputStreamReader(resource.getInputStream(), StandardCharsets.UTF_8)) {
                translations.put(language, gson.fromJson(reader, new TypeToken<Map<Integer, SpotInfo>>() {
                }.getType()));
            }
        }
    }

    /**
     * The spot's description in the given language, the English one when it has not been translated.
     */
    public SpotInfo get(Spot spot, AnalysisLanguage language) {
        SpotInfo info = language == AnalysisLanguage.PL
                ? spot.spotInfoPL()
                : translations.getOrDefault(language, Map.of()).get(spot.wgId());
        return info != null ? info : spot.spotInfo();
    }

    /** Every translated description of a language by spot id, empty for the languages of spots.json. */
    public Map<Integer, SpotInfo> all(AnalysisLanguage language) {
        return translations.getOrDefault(language, Map.of());
    }
}
