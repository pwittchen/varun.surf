package com.github.pwittchen.varun.controller;

import com.github.pwittchen.varun.data.spots.SpotInfoTranslations;
import com.github.pwittchen.varun.metrics.SpotsControllerMetrics;
import com.github.pwittchen.varun.model.forecast.HourlyForecast;
import com.github.pwittchen.varun.model.forecast.WindTimeline;
import com.github.pwittchen.varun.model.spot.Spot;
import com.github.pwittchen.varun.model.spot.SpotInfo;
import com.github.pwittchen.varun.service.AggregatorService;
import com.github.pwittchen.varun.service.ai.AnalysisLanguage;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;

import java.util.Optional;

@RestController
@RequestMapping("/api/v1/")
public class SpotsController {

    private final AggregatorService aggregatorService;
    private final SpotInfoTranslations spotInfoTranslations;
    private final SpotsControllerMetrics metrics;

    public SpotsController(
            AggregatorService aggregatorService,
            SpotInfoTranslations spotInfoTranslations,
            SpotsControllerMetrics metrics) {
        this.aggregatorService = aggregatorService;
        this.spotInfoTranslations = spotInfoTranslations;
        this.metrics = metrics;
    }

    @GetMapping("spots")
    public Flux<Spot> spots() {
        metrics.incrementSpotsRequestCounter();
        return Flux
                .fromIterable(aggregatorService.getSpots())
                .map(Spot::withoutCurrentConditionsHistoryAndForecastHourly);
    }

    /**
     * Hourly wind for every spot on one shared time grid, which is what the map's
     * forecast timeline steps through. Kept apart from the spots response, whose
     * per-spot hourly forecasts are stripped precisely because serving them for
     * the whole database at once would be megabytes.
     *
     * The optional {@code hours} parameter says how far the grid should reach: a
     * desktop map asks for the whole forecast run, a phone for the few days its
     * slider can address, and neither pays for the other's payload. The grid is
     * trimmed to the hours the forecast actually holds, so an over-long request is
     * answered with what there is.
     */
    @GetMapping("wind")
    public Mono<WindTimeline> wind(@RequestParam(value = "hours", required = false) Integer hours) {
        metrics.incrementWindRequestCounter();
        return Mono.fromSupplier(() -> hours == null
                ? aggregatorService.getWindTimeline()
                : aggregatorService.getWindTimeline(hours));
    }

    /**
     * One spot's hourly forecast on the same grid, with every field the all-spots
     * wind timeline has to leave out for size: temperature, rain, cloud, pressure
     * and waves alongside the wind. A spot with no forecast cached yet answers with
     * an empty list of hours; an unknown one 404s.
     */
    @GetMapping("forecast/{wgId}")
    public Mono<ResponseEntity<HourlyForecast>> forecast(@PathVariable int wgId) {
        metrics.incrementForecastRequestCounter();
        return Mono
                .fromSupplier(() -> aggregatorService.getHourlyForecast(wgId))
                .map(forecast -> forecast
                        .map(ResponseEntity::ok)
                        .orElseGet(() -> ResponseEntity.notFound().build()));
    }

    @GetMapping("spots/{id}")
    public Mono<ResponseEntity<Spot>> spot(@PathVariable int id) {
        metrics.incrementSpotByIdRequestCounter();
        return Mono
                .justOrEmpty(aggregatorService.getSpotById(id))
                .map(ResponseEntity::ok)
                .defaultIfEmpty(ResponseEntity.notFound().build())
                .doOnSuccess(_ -> aggregatorService.fetchForecastsForAllModels(id));
    }

    @GetMapping("spots/{id}/{model}")
    public Mono<ResponseEntity<Spot>> spot(@PathVariable int id, @PathVariable String model) {
        metrics.incrementSpotByIdRequestCounter();
        return Mono
                .justOrEmpty(aggregatorService.getSpotById(id, model))
                .map(ResponseEntity::ok)
                .defaultIfEmpty(ResponseEntity.notFound().build())
                .doOnSuccess(_ -> aggregatorService.fetchForecastsForAllModels(id));
    }

    /**
     * What the spot is like - its type, hazards, season, description - in one language.
     * The spot itself carries only the English and Polish texts, see {@link SpotInfoTranslations}.
     *
     * @param language a code the website supports
     * @return the description, in English when the spot has none in that language; 400 for
     * an unsupported {@code language}, 404 for an unknown spot
     */
    @GetMapping("spots/{id}/info")
    public Mono<ResponseEntity<SpotInfo>> spotInfo(@PathVariable int id, @RequestParam("language") String language) {
        Optional<AnalysisLanguage> supported = AnalysisLanguage.fromTag(language);
        if (supported.isEmpty()) {
            return Mono.just(ResponseEntity.badRequest().build());
        }
        return Mono
                .justOrEmpty(aggregatorService.getSpotById(id))
                .mapNotNull(spot -> spotInfoTranslations.get(spot, supported.get()))
                .map(ResponseEntity::ok)
                .defaultIfEmpty(ResponseEntity.notFound().build());
    }

    /**
     * Writes one spot's AI analysis, and answers with the spot carrying it.
     *
     * This is the only thing that spends an LLM call on an analysis: nothing
     * generates one in the background any more. An analysis still inside its day-long
     * lifetime is answered from the cache without reaching the model, so a reload - or
     * a second visitor - costs nothing.
     *
     * There are two ways to ask. The website sends {@code language} and gets that one
     * language written. The Android app sends {@code lang} and gets English and Polish
     * written together, which is what its released versions expect. Both share one path
     * because nginx rate-limits the paid endpoint by it.
     *
     * @param id       Windguru id of the spot
     * @param language the one language to write, as a code the website supports
     * @param lang     the language the app is reading in ("pl", anything else is English)
     * @return the spot as {@code GET spots/{id}} would serve it, with the analysis
     * filled in; 400 for an unsupported {@code language}, 404 for an unknown spot, 503
     * when the analysis could not be written
     */
    @PostMapping("spots/{id}/analysis")
    public Mono<ResponseEntity<Spot>> generateAiAnalysis(
            @PathVariable int id,
            @RequestParam(value = "language", required = false) String language,
            @RequestParam(value = "lang", required = false, defaultValue = "en") String lang) {
        metrics.incrementAiAnalysisRequestCounter();

        if (language != null && AnalysisLanguage.fromTag(language).isEmpty()) {
            return Mono.just(ResponseEntity.badRequest().build());
        }

        if (aggregatorService.getSpotById(id).isEmpty()) {
            return Mono.just(ResponseEntity.notFound().build());
        }

        Mono<String> analysis = language != null
                ? aggregatorService.generateAiAnalysis(id, language)
                : aggregatorService.generateAiAnalysisInEnglishAndPolish(id, lang);

        return analysis
                .map(_ -> aggregatorService
                        .getSpotById(id)
                        .map(ResponseEntity::ok)
                        .orElseGet(() -> ResponseEntity.notFound().build()))
                .defaultIfEmpty(ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE).build());
    }

    /**
     * Fetches one spot's ICM forecast from the meteo.pl API, and answers with the
     * spot carrying the result - so the caller can repopulate its model dropdown
     * from {@code availableModels} without a second request.
     *
     * Opening a spot fetches ICM along with every other model, so this only serves
     * clients that ask for it by name; a spot that already has one is answered from
     * the cache.
     *
     * @param id Windguru id of the spot
     * @return the spot with ICM among its models; 404 for an unknown spot, 503 when
     * no forecast could be fetched (country outside ICM, no coordinates, or the API
     * failed)
     */
    @PostMapping("spots/{id}/icm")
    public Mono<ResponseEntity<Spot>> generateIcmForecast(@PathVariable int id) {
        if (aggregatorService.getSpotById(id).isEmpty()) {
            return Mono.just(ResponseEntity.notFound().build());
        }

        return aggregatorService
                .generateIcmForecast(id)
                .map(generated -> {
                    if (!generated) {
                        return ResponseEntity.<Spot>status(HttpStatus.SERVICE_UNAVAILABLE).build();
                    }
                    return aggregatorService
                            .getSpotById(id)
                            .map(ResponseEntity::ok)
                            .orElseGet(() -> ResponseEntity.notFound().build());
                });
    }
}
