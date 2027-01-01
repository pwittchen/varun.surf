package com.github.pwittchen.varun.controller;

import com.github.pwittchen.varun.data.articles.ArticlesDataProvider;
import com.github.pwittchen.varun.model.article.Article;
import com.github.pwittchen.varun.model.article.ArticleSpot;
import com.github.pwittchen.varun.model.forecast.HourlyForecast;
import com.github.pwittchen.varun.model.spot.Spot;
import com.github.pwittchen.varun.service.AggregatorService;
import com.github.pwittchen.varun.service.ai.AnalysisLanguage;
import com.github.pwittchen.varun.service.articles.ArticleRenderer;
import com.github.pwittchen.varun.service.articles.ArticleUrls;
import org.springframework.core.io.ClassPathResource;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import reactor.core.publisher.Mono;

import java.io.IOException;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Optional;

/**
 * The articles: their pages in every language, the same texts as Markdown for AI assistants,
 * and the live data of the spots they show.
 */
@RestController
public class ArticlesController {

    private static final MediaType MARKDOWN = MediaType.parseMediaType("text/markdown;charset=UTF-8");

    private final ArticlesDataProvider articles;
    private final ArticleRenderer renderer;
    private final AggregatorService aggregatorService;

    private volatile String template;

    public ArticlesController(
            ArticlesDataProvider articles,
            ArticleRenderer renderer,
            AggregatorService aggregatorService
    ) {
        this.articles = articles;
        this.renderer = renderer;
        this.aggregatorService = aggregatorService;
    }

    @GetMapping("/articles")
    public Mono<ResponseEntity<String>> index() {
        return Mono.just(html(HttpStatus.OK, renderer.indexPage(template(), AnalysisLanguage.EN)));
    }

    @GetMapping("/article/{slug}")
    public Mono<ResponseEntity<String>> article(@PathVariable String slug) {
        return Mono.just(articlePage(slug, AnalysisLanguage.EN));
    }

    @GetMapping("/{language}/articles")
    public Mono<ResponseEntity<String>> translatedIndex(@PathVariable String language) {
        return Mono.just(AnalysisLanguage.fromTag(language)
                .map(known -> isAddressOf(known, language)
                        ? html(HttpStatus.OK, renderer.indexPage(template(), known))
                        : redirect(HttpStatus.MOVED_PERMANENTLY, ArticleUrls.index(known)))
                .orElseGet(this::notFound));
    }

    @GetMapping("/{language}/article/{slug}")
    public Mono<ResponseEntity<String>> translatedArticle(@PathVariable String language, @PathVariable String slug) {
        return Mono.just(AnalysisLanguage.fromTag(language)
                .map(known -> isAddressOf(known, language) || articles.languages(slug).isEmpty()
                        ? articlePage(slug, known)
                        : redirect(HttpStatus.MOVED_PERMANENTLY, ArticleUrls.article(slug, known)))
                .orElseGet(this::notFound));
    }

    @GetMapping("/llms/articles.md")
    public Mono<ResponseEntity<String>> indexMarkdown(@RequestParam(required = false) String language) {
        return Mono.just(markdown(renderer.indexMarkdown(
                AnalysisLanguage.fromTag(language).orElse(AnalysisLanguage.EN))));
    }

    @GetMapping("/llms/articles/{slug}.md")
    public Mono<ResponseEntity<String>> articleMarkdown(
            @PathVariable String slug,
            @RequestParam(required = false) String language
    ) {
        return Mono.just(articles.get(slug, AnalysisLanguage.fromTag(language).orElse(AnalysisLanguage.EN))
                .map(article -> markdown(renderer.articleMarkdown(article)))
                .orElseGet(() -> ResponseEntity.notFound().build()));
    }

    /**
     * Live wind and the forecast of the spots an article shows, read from the caches: a page of
     * ten spots must not ask Windguru for ten spots, which opening them one by one would.
     */
    @GetMapping("/api/v1/articles/{slug}/spots")
    public Mono<ResponseEntity<List<ArticleSpot>>> spots(@PathVariable String slug) {
        return Mono.just(articles.languages(slug).stream()
                .findFirst()
                .flatMap(language -> articles.get(slug, language))
                .map(article -> ResponseEntity.ok(article.spots().stream()
                        .map(aggregatorService::getSpotByUrlKey)
                        .flatMap(Optional::stream)
                        .map(this::liveData)
                        .toList()))
                .orElseGet(() -> ResponseEntity.notFound().build()));
    }

    private ArticleSpot liveData(Spot spot) {
        List<ArticleSpot.Hour> hours = aggregatorService.getHourlyForecast(spot.wgId())
                .map(HourlyForecast::hours)
                .orElse(List.of())
                .stream()
                .map(hour -> new ArticleSpot.Hour(hour.date(), hour.wind(), hour.gusts(), hour.direction()))
                .toList();
        return new ArticleSpot(spot.wgId(), spot.urlKey(), spot.name(), spot.coordinates(),
                spot.currentConditions(), hours);
    }

    private ResponseEntity<String> articlePage(String slug, AnalysisLanguage language) {
        Optional<Article> article = articles.get(slug, language);
        if (article.isPresent()) {
            return html(HttpStatus.OK, renderer.articlePage(template(), article.get()));
        }
        // Not translated yet: the language it is written in rather than nothing
        return articles.languages(slug).stream()
                .findFirst()
                .map(written -> redirect(HttpStatus.FOUND, ArticleUrls.article(slug, written)))
                .orElseGet(this::notFound);
    }

    /** English has no language in its address, so {@code /en/articles} is not one of them */
    private boolean isAddressOf(AnalysisLanguage language, String segment) {
        return language != AnalysisLanguage.EN && ArticleUrls.segment(language).equals(segment);
    }

    private ResponseEntity<String> notFound() {
        return html(HttpStatus.NOT_FOUND, renderer.indexPage(template(), AnalysisLanguage.EN));
    }

    private ResponseEntity<String> redirect(HttpStatus status, String path) {
        return ResponseEntity.status(status)
                .location(URI.create(path))
                .cacheControl(CacheControl.noCache())
                .build();
    }

    private ResponseEntity<String> html(HttpStatus status, String body) {
        return ResponseEntity.status(status).contentType(MediaType.TEXT_HTML).body(body);
    }

    private ResponseEntity<String> markdown(String body) {
        return ResponseEntity.ok().contentType(MARKDOWN).body(body);
    }

    private String template() {
        if (template == null) {
            try {
                template = new ClassPathResource("static/articles.html").getContentAsString(StandardCharsets.UTF_8);
            } catch (IOException e) {
                throw new IllegalStateException("Unable to load the articles template", e);
            }
        }
        return template;
    }
}
