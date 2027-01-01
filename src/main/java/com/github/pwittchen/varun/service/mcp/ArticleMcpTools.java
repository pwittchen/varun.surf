package com.github.pwittchen.varun.service.mcp;

import com.github.pwittchen.varun.data.articles.ArticlesDataProvider;
import com.github.pwittchen.varun.service.ai.AnalysisLanguage;
import com.github.pwittchen.varun.service.articles.ArticleRenderer;
import org.springframework.ai.tool.annotation.Tool;
import org.springframework.ai.tool.annotation.ToolParam;
import org.springframework.context.annotation.Lazy;
import org.springframework.stereotype.Service;

/**
 * The articles as MCP tools, in the Markdown {@code /llms/articles.md} serves.
 */
@Service
public class ArticleMcpTools {

    private static final String LANGUAGE_PARAM =
            "Language code, e.g. 'en', 'pl', 'de' or 'pt-BR'. Defaults to English.";

    private final ArticlesDataProvider articles;
    private final ArticleRenderer renderer;

    public ArticleMcpTools(ArticlesDataProvider articles, @Lazy ArticleRenderer renderer) {
        this.articles = articles;
        this.renderer = renderer;
    }

    @Tool(
            name = "list_articles",
            description = "List the kitesurfing guides published on varun.surf, such as the best kite spots "
                    + "of a country or how to choose a kite size. Returns Markdown with titles, summaries and slugs "
                    + "(the file name in each link). Use get_article with a slug to read one."
    )
    public String listArticles(@ToolParam(required = false, description = LANGUAGE_PARAM) String language) {
        return renderer.indexMarkdown(language(language));
    }

    @Tool(
            name = "get_article",
            description = "Read one varun.surf guide as Markdown: recommended kite spots with their best wind, "
                    + "season, level and hazards, and answers to common questions. Use it when the question is "
                    + "where to go kitesurfing in general rather than what the wind is doing now."
    )
    public String getArticle(
            @ToolParam(description = "Article slug from list_articles, e.g. 'best-kitesurfing-spots-in-poland'")
            String slug,
            @ToolParam(required = false, description = LANGUAGE_PARAM)
            String language
    ) {
        return articles.get(slug == null ? "" : slug.trim(), language(language))
                .map(renderer::articleMarkdown)
                .orElseGet(() -> "No article found for slug '" + slug
                        + "'. Use list_articles to see available articles.");
    }

    private AnalysisLanguage language(String tag) {
        return AnalysisLanguage.fromTag(tag).orElse(AnalysisLanguage.EN);
    }
}
