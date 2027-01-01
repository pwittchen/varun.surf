package com.github.pwittchen.varun.controller;

import com.github.pwittchen.varun.data.articles.ArticlesDataProvider;
import com.github.pwittchen.varun.model.spot.Spot;
import com.github.pwittchen.varun.service.AggregatorService;
import com.github.pwittchen.varun.service.seo.SeoService;
import org.springframework.core.io.ClassPathResource;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.http.server.reactive.ServerHttpRequest;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;
import reactor.core.publisher.Mono;

import java.io.IOException;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.function.BiFunction;

/**
 * Serves the spot and country HTML pages with server-side rendered SEO metadata
 * (unique title, description, canonical, Open Graph, Twitter Card, JSON-LD), and
 * a dynamic sitemap covering every spot and country page. Without this, every
 * spot page would share the generic static {@code spot.html} metadata.
 */
@RestController
public class SeoController {

    private final AggregatorService aggregatorService;
    private final SeoService seoService;
    private final ArticlesDataProvider articles;

    private volatile String spotTemplate;
    private volatile String tvTemplate;
    private volatile String indexTemplate;

    public SeoController(
            AggregatorService aggregatorService,
            SeoService seoService,
            ArticlesDataProvider articles
    ) {
        this.aggregatorService = aggregatorService;
        this.seoService = seoService;
        this.articles = articles;
    }

    /**
     * @param key the spot's slug, or its id - the address every spot had before the slugs,
     *            which is out there in links, bookmarks and the older Android apps
     */
    @GetMapping("/spot/{key}")
    public Mono<ResponseEntity<String>> spotPage(@PathVariable String key, ServerHttpRequest request) {
        return Mono.just(spotResponse(key, "", request, loadSpotTemplate(), seoService::injectSpotSeo));
    }

    @GetMapping("/spot/{key}/tv")
    public Mono<ResponseEntity<String>> spotTvPage(@PathVariable String key, ServerHttpRequest request) {
        return Mono.just(spotResponse(key, "/tv", request, loadTvTemplate(), seoService::injectSpotTvSeo));
    }

    private ResponseEntity<String> spotResponse(
            String key,
            String suffix,
            ServerHttpRequest request,
            String template,
            BiFunction<String, Spot, String> injectSeo
    ) {
        Optional<Spot> spot = aggregatorService.getSpotByUrlKey(key);
        if (spot.isEmpty()) {
            // The page itself says the spot was not found
            return ResponseEntity.status(HttpStatus.NOT_FOUND)
                    .contentType(MediaType.TEXT_HTML)
                    .body(template);
        }
        String urlKey = spot.get().urlKey();
        if (!key.equals(urlKey)) {
            return redirectToSpot(urlKey + suffix, request.getURI().getRawQuery());
        }
        return htmlResponse(injectSeo.apply(template, spot.get()));
    }

    /**
     * Permanent, so search engines move what the old address earned to the new one, but
     * revalidated by browsers: a renamed spot changes the target.
     */
    private ResponseEntity<String> redirectToSpot(String path, String rawQuery) {
        String location = "/spot/" + path + (rawQuery == null ? "" : "?" + rawQuery);
        return ResponseEntity.status(HttpStatus.MOVED_PERMANENTLY)
                .location(URI.create(location))
                .cacheControl(CacheControl.noCache())
                .build();
    }

    @GetMapping("/country/{countryName}")
    public Mono<ResponseEntity<String>> countryPage(@PathVariable String countryName) {
        String template = loadIndexTemplate();
        List<Spot> spots = aggregatorService.getSpots();
        String slug = countryName.toLowerCase(Locale.ROOT);
        String html = spots.stream()
                .map(Spot::country)
                .filter(c -> c != null && seoService.normalizeCountry(c).equals(slug))
                .findFirst()
                .map(country -> {
                    int count = (int) spots.stream()
                            .filter(s -> country.equals(s.country())).count();
                    return seoService.injectCountrySeo(template, country, count);
                })
                .orElse(template);
        return Mono.just(htmlResponse(html));
    }

    @GetMapping(value = "/sitemap.xml", produces = MediaType.APPLICATION_XML_VALUE)
    public Mono<String> sitemap() {
        return Mono.just(seoService.buildSitemap(aggregatorService.getSpots(), articles));
    }

    private ResponseEntity<String> htmlResponse(String html) {
        return ResponseEntity.ok()
                .contentType(MediaType.TEXT_HTML)
                .body(html);
    }

    private String loadSpotTemplate() {
        if (spotTemplate == null) {
            spotTemplate = readResource("static/spot.html");
        }
        return spotTemplate;
    }

    private String loadTvTemplate() {
        if (tvTemplate == null) {
            tvTemplate = readResource("static/tv.html");
        }
        return tvTemplate;
    }

    private String loadIndexTemplate() {
        if (indexTemplate == null) {
            indexTemplate = readResource("static/index.html");
        }
        return indexTemplate;
    }

    private String readResource(String path) {
        try {
            return new ClassPathResource(path)
                    .getContentAsString(StandardCharsets.UTF_8);
        } catch (IOException e) {
            throw new IllegalStateException("Unable to load template: " + path, e);
        }
    }
}
