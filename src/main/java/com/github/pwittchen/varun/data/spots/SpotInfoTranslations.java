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
 * Spot descriptions in the languages of the website. Every language is a file of its own,
 * {@code spot-info/<code>.json}, holding a {@link SpotInfo} per spot id. {@link Spot} carries
 * only the English and Polish ones, put there by {@link JsonSpotsDataProvider}: the spots list
 * would otherwise carry all of them for every spot, while a reader needs one.
 */
@Component
public class SpotInfoTranslations {
    public static final String RESOURCE_DIRECTORY = "spot-info/";

    private final Map<AnalysisLanguage, Map<Integer, SpotInfo>> translations = new EnumMap<>(AnalysisLanguage.class);

    public SpotInfoTranslations(Gson gson) throws IOException {
        for (AnalysisLanguage language : AnalysisLanguage.values()) {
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
        SpotInfo info = all(language).get(spot.wgId());
        return info != null ? info : all(AnalysisLanguage.EN).get(spot.wgId());
    }

    /** Every description of a language by spot id. */
    public Map<Integer, SpotInfo> all(AnalysisLanguage language) {
        return translations.get(language);
    }
}
