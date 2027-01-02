package com.github.pwittchen.varun.controller;

import com.github.pwittchen.varun.data.articles.ArticlesDataProvider;
import com.github.pwittchen.varun.data.spots.JsonSpotsDataProvider;
import com.github.pwittchen.varun.data.spots.SpotInfoTranslations;
import com.github.pwittchen.varun.model.forecast.Forecast;
import com.github.pwittchen.varun.model.forecast.HourlyForecast;
import com.github.pwittchen.varun.model.spot.Spot;
import com.github.pwittchen.varun.service.AggregatorService;
import com.github.pwittchen.varun.service.ai.AnalysisLanguage;
import com.github.pwittchen.varun.service.articles.ArticleRenderer;
import com.google.gson.Gson;
import com.google.gson.JsonParser;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.http.HttpStatus;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.test.web.reactive.server.WebTestClient;

import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.function.Function;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

import static com.google.common.truth.Truth.assertThat;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class ArticlesControllerTest {

    // Written the way the minifier leaves it
    private static final String TEMPLATE =
            "<!doctype html><html lang=en><head><title>Articles</title></head><body>{{content}}</body></html>";
    private static final String POLAND = "best-kitesurfing-spots-in-poland";
    private static final String SEASONS = "when-and-where-to-kitesurf";

    private static WebTestClient client;

    @BeforeAll
    static void setUp() throws Exception {
        Gson gson = new Gson();
        SpotInfoTranslations translations = new SpotInfoTranslations(gson);
        Map<String, Spot> spots = new JsonSpotsDataProvider(gson, translations).getSpots()
                .collect(Collectors.toMap(Spot::slug, Function.identity()))
                .block();
        AggregatorService aggregatorService = mock(AggregatorService.class);
        when(aggregatorService.getSpotByUrlKey(anyString()))
                .thenAnswer(call -> Optional.ofNullable(spots.get(call.<String>getArgument(0))));
        when(aggregatorService.getHourlyForecast(anyInt())).thenAnswer(call -> Optional.of(new HourlyForecast(
                call.getArgument(0),
                List.of(new Forecast("Fri 01 Jan 2027 12:00", 15, 21, "W", 5, 0, 0, 1010)))));

        ArticlesDataProvider articles = new ArticlesDataProvider(gson);
        ArticlesController controller = new ArticlesController(
                articles, new ArticleRenderer(articles, translations, aggregatorService), aggregatorService);
        ReflectionTestUtils.setField(controller, "template", TEMPLATE);
        client = WebTestClient.bindToController(controller)
                .configureClient()
                .codecs(codecs -> codecs.defaultCodecs().maxInMemorySize(1024 * 1024))
                .build();
    }

    @Test
    void shouldServeTheWholeArticleWithoutJavaScript() {
        String html = body("/pl/article/" + POLAND);

        assertThat(html).contains("<html lang=\"pl\"");
        assertThat(html).contains("<title>Najlepsze spoty kitesurfingowe w Polsce | VARUN.SURF</title>");
        assertThat(html).contains("<h1>Najlepsze spoty kitesurfingowe w Polsce</h1>");
        assertThat(html).contains("<a href=\"/spot/jastarnia\">Jastarnia</a>");
        assertThat(html).contains("<dt>Najlepszy wiatr</dt>");
        assertThat(html).contains("<span>Polska</span>");
        assertThat(html).doesNotContain("{{content}}");
    }

    @Test
    void shouldDescribeEveryLanguageOfAnArticleToSearchEngines() {
        String html = body("/pl/article/" + POLAND);

        assertThat(html).contains("<link rel=\"canonical\" href=\"https://varun.surf/pl/article/" + POLAND + "\">");
        for (AnalysisLanguage language : AnalysisLanguage.values()) {
            assertThat(html).contains("<link rel=\"alternate\" hreflang=\"" + language.code() + "\"");
        }
        assertThat(html).contains("hreflang=\"x-default\" href=\"https://varun.surf/article/" + POLAND + "\"");
        assertThat(html).contains("hreflang=\"pt-BR\" href=\"https://varun.surf/pt-br/article/" + POLAND + "\"");
    }

    @Test
    void shouldCarryValidStructuredData() {
        String html = body("/article/" + POLAND);

        List<String> types = Pattern.compile("<script type=\"application/ld\\+json\">(.*?)</script>")
                .matcher(html).results()
                .map(script -> JsonParser.parseString(script.group(1)).getAsJsonObject().get("@type").getAsString())
                .toList();
        assertThat(types).containsExactly("Article", "BreadcrumbList", "ItemList", "FAQPage").inOrder();
    }

    @Test
    void shouldListTheArticles() {
        assertThat(body("/articles")).contains("href=\"/article/" + POLAND + "\"");
        assertThat(body("/de/articles")).contains("href=\"/de/article/" + POLAND + "\"");
    }

    @ParameterizedTest
    @CsvSource({
            "/en/articles, /articles",
            "/en/article/best-kitesurfing-spots-in-poland, /article/best-kitesurfing-spots-in-poland",
            "/PL/articles, /pl/articles",
            "/pt-BR/article/best-kitesurfing-spots-in-poland, /pt-br/article/best-kitesurfing-spots-in-poland"
    })
    void shouldKeepOneAddressPerLanguage(String path, String location) {
        client.get().uri(path).exchange()
                .expectStatus().isEqualTo(HttpStatus.MOVED_PERMANENTLY)
                .expectHeader().location(location);
    }

    @ParameterizedTest
    @CsvSource({"/article/nope", "/pl/article/nope", "/en/article/nope", "/xx/articles", "/xx/article/nope"})
    void shouldAnswerNotFound(String path) {
        client.get().uri(path).exchange().expectStatus().isNotFound();
    }

    @Test
    void shouldServeMarkdown() {
        assertThat(body("/llms/articles.md")).contains("https://varun.surf/llms/articles/" + POLAND + ".md");

        String polish = body("/llms/articles/" + POLAND + ".md?language=pl");
        assertThat(polish).startsWith("# Najlepsze spoty kitesurfingowe w Polsce\n");
        assertThat(polish).contains("### Jastarnia, Polska");
        assertThat(polish).contains("https://varun.surf/llms/spots/500760/wind.md");

        client.get().uri("/llms/articles/nope.md").exchange().expectStatus().isNotFound();
    }

    @Test
    void shouldPlaceTheSceneOfASpot() {
        assertThat(body("/article/kitesurfing-on-lakes-in-poland"))
                .contains("data-widget=\"spot-3d\" data-spots=\"1068590\"");
    }

    @Test
    void shouldServeTheSeasonsWithoutJavaScript() {
        String html = body("/pl/article/" + SEASONS);
        assertThat(html).contains("data-widget=\"season-map\" data-seasons=\"");
        assertThat(html).contains("<a href=\"/spot/jericoacoara\">Jericoacoara</a> <span>Brazylia</span>");
        assertThat(html).contains("aria-label=\"Szczyt sezonu\"");
        assertThat(html).contains("<td data-month=\"listopad\">");

        // January to December, the high season from August to November
        assertThat(body("/llms/articles/" + SEASONS + ".md"))
                .contains("| Jericoacoara, Brazil | ● |  |  |  |  |  | ● | ●● | ●● | ●● | ●● | ● |");
    }

    @Test
    void shouldServeLiveDataOfTheSpotsOfAnArticle() {
        client.get().uri("/api/v1/articles/" + POLAND + "/spots").exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.length()").isEqualTo(9)
                .jsonPath("$[0].slug").isEqualTo("jastarnia")
                .jsonPath("$[0].hours[0].wind").isEqualTo(15.0);

        client.get().uri("/api/v1/articles/nope/spots").exchange().expectStatus().isNotFound();
    }

    private static String body(String path) {
        return client.get().uri(path).exchange()
                .expectStatus().isOk()
                .expectBody(String.class).returnResult().getResponseBody();
    }
}
