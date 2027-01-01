package com.github.pwittchen.varun.data.articles;

import com.github.pwittchen.varun.model.article.Article;
import com.github.pwittchen.varun.model.article.ArticleEntry;
import com.github.pwittchen.varun.model.article.ArticleText;
import com.github.pwittchen.varun.model.article.SpotSeason;
import com.github.pwittchen.varun.service.ai.AnalysisLanguage;
import com.google.gson.Gson;
import com.google.gson.reflect.TypeToken;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.io.InputStreamReader;
import java.io.Reader;
import java.lang.reflect.Type;
import java.nio.charset.StandardCharsets;
import java.util.Comparator;
import java.util.EnumMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

/**
 * The articles, read from {@code articles/} at startup:
 * <ul>
 *   <li>{@code index.json} - what does not depend on the language, an entry per article</li>
 *   <li>{@code <language>/<slug>.json} - the text, a file per article and language</li>
 *   <li>{@code labels/<language>.json} - the copy around the articles</li>
 *   <li>{@code seasons.json} - the windy months of the spots on the season map</li>
 * </ul>
 */
@Component
public class ArticlesDataProvider {

    public static final String RESOURCE_DIRECTORY = "articles/";

    private final Map<AnalysisLanguage, Map<String, Article>> articles = new EnumMap<>(AnalysisLanguage.class);
    private final Map<AnalysisLanguage, Map<String, String>> labels = new EnumMap<>(AnalysisLanguage.class);

    private final List<SpotSeason> seasons;

    public ArticlesDataProvider(Gson gson) throws IOException {
        seasons = read(gson, "seasons.json", new TypeToken<List<SpotSeason>>() {
        }.getType());
        List<ArticleEntry> entries = read(gson, "index.json", new TypeToken<List<ArticleEntry>>() {
        }.getType());
        List<ArticleEntry> newestFirst = entries.stream()
                .sorted(Comparator.comparing(ArticleEntry::published).reversed())
                .toList();

        for (AnalysisLanguage language : AnalysisLanguage.values()) {
            labels.put(language, read(gson, "labels/" + language.code() + ".json", new TypeToken<Map<String, String>>() {
            }.getType()));

            Map<String, Article> translated = new LinkedHashMap<>();
            for (ArticleEntry entry : newestFirst) {
                String file = language.code() + "/" + entry.slug() + ".json";
                if (new ClassPathResource(RESOURCE_DIRECTORY + file).exists()) {
                    translated.put(entry.slug(), new Article(entry, language, read(gson, file, ArticleText.class)));
                }
            }
            articles.put(language, translated);
        }
    }

    /** The articles written in a language, the newest first. */
    public List<Article> all(AnalysisLanguage language) {
        return List.copyOf(articles.get(language).values());
    }

    public Optional<Article> get(String slug, AnalysisLanguage language) {
        return Optional.ofNullable(articles.get(language).get(slug));
    }

    /** The languages an article is written in. */
    public List<AnalysisLanguage> languages(String slug) {
        return articles.entrySet().stream()
                .filter(entry -> entry.getValue().containsKey(slug))
                .map(Map.Entry::getKey)
                .toList();
    }

    public Map<String, String> labels(AnalysisLanguage language) {
        return labels.get(language);
    }

    /** The spots of the season map and the season table. */
    public List<SpotSeason> seasons() {
        return seasons;
    }

    private static <T> T read(Gson gson, String file, Type type) throws IOException {
        ClassPathResource resource = new ClassPathResource(RESOURCE_DIRECTORY + file);
        try (Reader reader = new InputStreamReader(resource.getInputStream(), StandardCharsets.UTF_8)) {
            return gson.fromJson(reader, type);
        }
    }
}
