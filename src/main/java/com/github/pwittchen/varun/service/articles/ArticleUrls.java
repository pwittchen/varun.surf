package com.github.pwittchen.varun.service.articles;

import com.github.pwittchen.varun.service.ai.AnalysisLanguage;

import java.util.Locale;

/**
 * Addresses of the articles. Every language has its own, which is what lets a search engine
 * index each of them: English at {@code /article/<slug>}, the others at
 * {@code /<language>/article/<slug>}. {@code articles.js} builds the same ones.
 */
public final class ArticleUrls {

    public static final String BASE_URL = "https://varun.surf";

    private ArticleUrls() {
    }

    public static String index(AnalysisLanguage language) {
        return prefix(language) + "/articles";
    }

    public static String article(String slug, AnalysisLanguage language) {
        return prefix(language) + "/article/" + slug;
    }

    public static String markdown(String slug, AnalysisLanguage language) {
        return "/llms/articles/" + slug + ".md"
                + (language == AnalysisLanguage.EN ? "" : "?language=" + language.code());
    }

    private static String prefix(AnalysisLanguage language) {
        return language == AnalysisLanguage.EN ? "" : "/" + segment(language);
    }

    public static String segment(AnalysisLanguage language) {
        return language.code().toLowerCase(Locale.ROOT);
    }
}
