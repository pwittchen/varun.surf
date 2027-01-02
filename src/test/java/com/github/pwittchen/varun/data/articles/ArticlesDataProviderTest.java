package com.github.pwittchen.varun.data.articles;

import com.github.pwittchen.varun.data.spots.JsonSpotsDataProvider;
import com.github.pwittchen.varun.data.spots.SpotInfoTranslations;
import com.github.pwittchen.varun.model.article.Article;
import com.github.pwittchen.varun.model.article.ArticleBlock;
import com.github.pwittchen.varun.model.article.ArticleBlock.Picture;
import com.github.pwittchen.varun.model.article.ArticleBlock.Question;
import com.github.pwittchen.varun.model.article.SpotSeason;
import com.github.pwittchen.varun.model.spot.Spot;
import com.github.pwittchen.varun.service.ai.AnalysisLanguage;
import com.google.gson.Gson;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.springframework.core.io.ClassPathResource;

import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;
import java.util.Set;
import java.util.regex.MatchResult;
import java.util.regex.Pattern;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

import static com.google.common.truth.Truth.assertThat;
import static com.google.common.truth.Truth.assertWithMessage;

/**
 * Guards the content itself: a typo in a spot, a picture or a link of an article shows up here
 * rather than as a hole in the page.
 */
class ArticlesDataProviderTest {

    private static final Pattern LINK = Pattern.compile("]\\(([^)]+)\\)");
    private static final Set<String> TYPES = Set.of(
            ArticleBlock.TEXT, ArticleBlock.HEADING, ArticleBlock.LIST, ArticleBlock.TIP, ArticleBlock.IMAGE,
            ArticleBlock.GALLERY, ArticleBlock.VIDEO, ArticleBlock.SPOT, ArticleBlock.SPOT_3D,
            ArticleBlock.SPOTS_MAP, ArticleBlock.SPOTS_WIND, ArticleBlock.SPOTS_TABLE, ArticleBlock.CALCULATOR, ArticleBlock.SEASON_MAP,
            ArticleBlock.SEASON_TABLE, ArticleBlock.FAQ);

    private static ArticlesDataProvider articles;
    private static Set<String> spotSlugs;

    @BeforeAll
    static void setUp() throws Exception {
        Gson gson = new Gson();
        articles = new ArticlesDataProvider(gson);
        spotSlugs = new JsonSpotsDataProvider(gson, new SpotInfoTranslations(gson)).getSpots()
                .map(Spot::slug)
                .collect(Collectors.toSet())
                .block();
    }

    @Test
    void shouldHaveValidEntries() {
        assertThat(articles.all(AnalysisLanguage.EN)).isNotEmpty();
        for (Article article : articles.all(AnalysisLanguage.EN)) {
            assertThat(article.slug()).matches("[a-z0-9]+(-[a-z0-9]+)*");
            assertThat(LocalDate.parse(article.entry().published()))
                    .isAtMost(LocalDate.parse(article.entry().updated()));
            assertPicture(article.slug(), article.entry().image());
        }
    }

    @Test
    void shouldHaveAnEntryForEveryFile() throws Exception {
        Path directory = new ClassPathResource(ArticlesDataProvider.RESOURCE_DIRECTORY).getFile().toPath();
        for (AnalysisLanguage language : AnalysisLanguage.values()) {
            try (var files = Files.list(directory.resolve(language.code()))) {
                assertWithMessage(language.code())
                        .that(files.map(file -> file.getFileName().toString().replace(".json", "")).toList())
                        .containsExactlyElementsIn(articles.all(language).stream().map(Article::slug).toList());
            }
        }
    }

    @ParameterizedTest
    @EnumSource(AnalysisLanguage.class)
    void shouldHaveEveryArticleBuiltTheSameWayInEveryLanguage(AnalysisLanguage language) {
        for (Article english : articles.all(AnalysisLanguage.EN)) {
            String name = language.code() + "/" + english.slug();
            Article translated = articles.get(english.slug(), language).orElse(null);
            assertWithMessage(name).that(translated).isNotNull();
            assertWithMessage(name).that(translated.title()).isNotEmpty();
            assertWithMessage(name).that(translated.text().description()).isNotEmpty();
            assertWithMessage(name).that(translated.text().imageAlt()).isNotEmpty();
            assertWithMessage(name).that(outline(translated)).containsExactlyElementsIn(outline(english)).inOrder();
        }
    }

    @ParameterizedTest
    @EnumSource(AnalysisLanguage.class)
    void shouldPointOnlyAtThingsThatExist(AnalysisLanguage language) {
        for (Article article : articles.all(language)) {
            String name = language.code() + "/" + article.slug();
            assertWithMessage(name).that(spotSlugs).containsAtLeastElementsIn(article.spots());
            for (ArticleBlock block : article.text().blocks()) {
                assertWithMessage(name).that(block.type()).isIn(TYPES);
                if (block.image() != null) {
                    assertPicture(name, block.image());
                }
                if (block.images() != null) {
                    block.images().stream().map(Picture::image).forEach(image -> assertPicture(name, image));
                }
                links(block).forEach(link -> assertLink(name, link));
            }
        }
    }

    @Test
    void shouldKnowTheSeasonOfSpotsThatExist() {
        List<String> spots = articles.seasons().stream().map(SpotSeason::spot).toList();
        assertThat(spots).containsNoDuplicates();
        assertThat(spotSlugs).containsAtLeastElementsIn(spots);
        articles.seasons().forEach(season -> {
            assertWithMessage(season.spot()).that(season.months()).matches("[012]{12}");
            assertWithMessage(season.spot()).that(season.months()).matches(".*[12].*");
        });
        // The map has something to recommend all year round
        IntStream.range(0, 12).forEach(month -> assertWithMessage("month %s", month + 1)
                .that(articles.seasons().stream().anyMatch(season -> season.months().charAt(month) == '2'))
                .isTrue());
    }

    @ParameterizedTest
    @EnumSource(AnalysisLanguage.class)
    void shouldHaveEveryLabelInEveryLanguage(AnalysisLanguage language) {
        assertThat(articles.labels(language).keySet())
                .isEqualTo(articles.labels(AnalysisLanguage.EN).keySet());
        articles.labels(language).values().forEach(label -> assertThat(label).isNotEmpty());
        assertThat(articles.labels(language).get("readingTime")).contains("{minutes}");
    }

    /** What has to be the same in every language: everything but the wording. */
    private static List<String> outline(Article article) {
        return article.text().blocks().stream()
                .map(block -> String.join("|",
                        block.type(),
                        String.valueOf(block.spot()),
                        String.valueOf(block.spots()),
                        String.valueOf(block.image()),
                        String.valueOf(block.video()),
                        String.valueOf(block.text() != null && !block.text().isBlank()),
                        String.valueOf(block.items() == null ? 0 : block.items().size()),
                        String.valueOf(block.images() == null ? 0 : block.images().size()),
                        String.valueOf(block.questions() == null ? 0 : block.questions().size()),
                        // A translation may order the links of a sentence its own way
                        links(block).stream().sorted().toList().toString()))
                .toList();
    }

    private static List<String> links(ArticleBlock block) {
        List<String> texts = new ArrayList<>();
        texts.add(block.text());
        texts.add(block.caption());
        if (block.items() != null) {
            texts.addAll(block.items());
        }
        if (block.questions() != null) {
            block.questions().stream().map(Question::answer).forEach(texts::add);
        }
        return texts.stream()
                .filter(Objects::nonNull)
                .flatMap(text -> LINK.matcher(text).results().map((MatchResult link) -> link.group(1)))
                .toList();
    }

    private static void assertLink(String name, String link) {
        if (link.startsWith("/spot/")) {
            assertWithMessage(name).that(link.substring("/spot/".length())).isIn(spotSlugs);
        } else if (link.startsWith("/article/")) {
            assertWithMessage(name).that(articles.languages(link.substring("/article/".length()))).isNotEmpty();
        } else {
            assertWithMessage(name).that(link).matches("(/|https://).*");
        }
    }

    private static void assertPicture(String name, String image) {
        assertWithMessage("%s: %s", name, image)
                .that(Files.exists(Path.of("src/frontend/images", image)))
                .isTrue();
    }
}
