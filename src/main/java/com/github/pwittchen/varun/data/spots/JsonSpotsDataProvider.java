package com.github.pwittchen.varun.data.spots;

import com.github.pwittchen.varun.model.spot.Spot;
import com.github.pwittchen.varun.service.ai.AnalysisLanguage;
import com.google.gson.Gson;
import com.google.gson.reflect.TypeToken;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;
import reactor.core.publisher.Flux;

import java.io.InputStreamReader;
import java.io.Reader;
import java.lang.reflect.Type;
import java.util.LinkedList;
import java.util.List;

/**
 * The spots of spots.json, each with its English and Polish description from
 * {@link SpotInfoTranslations} and its address from {@link SpotSlugs}.
 */
@Component
public class JsonSpotsDataProvider implements SpotsDataProvider {
    public static final String RESOURCE_FILE = "spots.json";
    private final List<Spot> spots = new LinkedList<>();

    @Autowired
    public JsonSpotsDataProvider(Gson gson, SpotInfoTranslations translations) throws Exception {
        this(gson, translations, RESOURCE_FILE);
    }

    public JsonSpotsDataProvider(Gson gson, SpotInfoTranslations translations, String resourceFile) throws Exception {
        try (Reader reader = new InputStreamReader(new ClassPathResource(resourceFile).getInputStream())) {
            Type listType = new TypeToken<List<Spot>>() {
            }.getType();
            List<Spot> loaded = gson.fromJson(reader, listType);
            for (Spot spot : SpotSlugs.assign(loaded)) {
                this.spots.add(spot.withSpotInfo(
                        translations.get(spot, AnalysisLanguage.EN),
                        translations.get(spot, AnalysisLanguage.PL)
                ));
            }
        }
    }

    @Override
    public Flux<Spot> getSpots() {
        return Flux.fromIterable(spots);
    }
}
