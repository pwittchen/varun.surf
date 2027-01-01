package com.github.pwittchen.varun.controller;

import com.github.pwittchen.varun.data.articles.ArticlesDataProvider;
import com.github.pwittchen.varun.data.spots.SpotSlugs;
import com.github.pwittchen.varun.model.spot.Spot;
import com.github.pwittchen.varun.service.AggregatorService;
import com.github.pwittchen.varun.service.seo.SeoService;
import com.google.gson.Gson;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.test.web.reactive.server.WebTestClient;

import java.util.List;
import java.util.Optional;

import static com.google.common.truth.Truth.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class SeoControllerTest {

    private static final String TEMPLATE = "<html><head><title>Spot</title></head><body></body></html>";

    private WebTestClient client;

    @BeforeEach
    void setUp() throws Exception {
        Spot kuznica = SpotSlugs.assign(List.of(new Gson().fromJson("""
                {"name": "Kuźnica", "country": "Poland", "windguruUrl": "https://www.windguru.cz/123"}
                """, Spot.class))).getFirst();

        AggregatorService aggregatorService = mock(AggregatorService.class);
        when(aggregatorService.getSpotByUrlKey(anyString())).thenReturn(Optional.empty());
        for (String key : List.of("kuznica", "123", "Kuźnica")) {
            when(aggregatorService.getSpotByUrlKey(key)).thenReturn(Optional.of(kuznica));
        }
        when(aggregatorService.getSpots()).thenReturn(List.of(kuznica));

        SeoController controller = new SeoController(
                aggregatorService, new SeoService(), new ArticlesDataProvider(new Gson()));
        // The real templates exist only once the frontend is built
        for (String template : List.of("spotTemplate", "tvTemplate", "indexTemplate")) {
            ReflectionTestUtils.setField(controller, template, TEMPLATE);
        }
        // The sitemap, articles in every language included, is over the client's default 256 KB
        client = WebTestClient.bindToController(controller)
                .configureClient()
                .codecs(codecs -> codecs.defaultCodecs().maxInMemorySize(16 * 1024 * 1024))
                .build();
    }

    @Test
    void shouldServeSpotUnderItsName() {
        String html = body("/spot/kuznica");

        assertThat(html).contains("<link rel=\"canonical\" href=\"https://varun.surf/spot/kuznica\">");
        assertThat(html).contains("<meta property=\"og:url\" content=\"https://varun.surf/spot/kuznica\">");
        assertThat(html).contains("<meta name=\"spot-id\" content=\"123\">");
    }

    @Test
    void shouldServeTvViewUnderTheNameWithTheSpotPageAsCanonical() {
        String html = body("/spot/kuznica/tv");

        assertThat(html).contains("<link rel=\"canonical\" href=\"https://varun.surf/spot/kuznica\">");
        assertThat(html).contains("<meta name=\"spot-id\" content=\"123\">");
    }

    @Test
    void shouldRedirectIdToName() {
        assertRedirect("/spot/123", "/spot/kuznica");
        assertRedirect("/spot/123/tv", "/spot/kuznica/tv");
    }

    @Test
    void shouldKeepTheQueryWhenRedirecting() {
        assertRedirect("/spot/123?utm_source=a%20b&x=1", "/spot/kuznica?utm_source=a%20b&x=1");
    }

    @Test
    void shouldRedirectNameWithDiacritics() {
        assertRedirect("/spot/Kuźnica", "/spot/kuznica");
    }

    @Test
    void shouldAnswerNotFoundWithThePageForUnknownSpot() {
        for (String path : List.of("/spot/999", "/spot/nowhere", "/spot/nowhere/tv")) {
            client.get().uri(path).exchange()
                    .expectStatus().isNotFound()
                    .expectBody(String.class).isEqualTo(TEMPLATE);
        }
    }

    @Test
    void shouldListNamesInSitemap() {
        String sitemap = body("/sitemap.xml");

        assertThat(sitemap).contains("<loc>https://varun.surf/spot/kuznica</loc>");
        assertThat(sitemap).doesNotContain("/spot/123");
    }

    private String body(String path) {
        return client.get().uri(path).exchange()
                .expectStatus().isOk()
                .expectBody(String.class).returnResult().getResponseBody();
    }

    private void assertRedirect(String from, String to) {
        client.get().uri(java.net.URI.create(from)).exchange()
                .expectStatus().isEqualTo(301)
                .expectHeader().valueEquals("Location", to)
                .expectHeader().valueEquals("Cache-Control", "no-cache");
    }
}
