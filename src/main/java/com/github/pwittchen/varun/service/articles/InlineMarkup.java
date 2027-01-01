package com.github.pwittchen.varun.service.articles;

import com.github.pwittchen.varun.service.ai.AnalysisLanguage;
import org.springframework.web.util.HtmlUtils;

import java.util.regex.MatchResult;
import java.util.regex.Pattern;

/**
 * The markup the texts of an article may carry: **bold**, *emphasis* and [links](/spot/jastarnia).
 * A link to another article is written without a language and leads to the reader's one.
 */
final class InlineMarkup {

    private static final String INDEX_PATH = "/articles";
    private static final String ARTICLE_PATH = "/article/";

    private static final Pattern LINK = Pattern.compile("\\[([^\\]]+)]\\(((?:/|https://)[^)\\s]*)\\)");
    private static final Pattern BOLD = Pattern.compile("\\*\\*(.+?)\\*\\*");
    private static final Pattern EMPHASIS = Pattern.compile("\\*(.+?)\\*");

    private InlineMarkup() {
    }

    static String toHtml(String text, AnalysisLanguage language) {
        String html = escape(text);
        html = BOLD.matcher(html).replaceAll("<strong>$1</strong>");
        html = EMPHASIS.matcher(html).replaceAll("<em>$1</em>");
        return LINK.matcher(html).replaceAll(link ->
                java.util.regex.Matcher.quoteReplacement(anchor(link, language)));
    }

    /** The same text for a Markdown document, its links absolute so they work outside the site. */
    static String toMarkdown(String text, AnalysisLanguage language) {
        return LINK.matcher(text).replaceAll(link -> java.util.regex.Matcher.quoteReplacement(
                "[" + link.group(1) + "](" + absolute(localize(link.group(2), language)) + ")"));
    }

    static String toPlainText(String text) {
        String plain = LINK.matcher(text).replaceAll("$1");
        return EMPHASIS.matcher(BOLD.matcher(plain).replaceAll("$1")).replaceAll("$1");
    }

    static String escape(String text) {
        return text == null ? "" : HtmlUtils.htmlEscape(text, "UTF-8");
    }

    private static String anchor(MatchResult link, AnalysisLanguage language) {
        String href = localize(link.group(2), language);
        String target = href.startsWith("/") ? "" : " target=\"_blank\" rel=\"noopener\"";
        return "<a href=\"" + href + "\"" + target + ">" + link.group(1) + "</a>";
    }

    private static String localize(String href, AnalysisLanguage language) {
        if (href.equals(INDEX_PATH)) {
            return ArticleUrls.index(language);
        }
        return href.startsWith(ARTICLE_PATH)
                ? ArticleUrls.article(href.substring(ARTICLE_PATH.length()), language)
                : href;
    }

    private static String absolute(String href) {
        return href.startsWith("/") ? ArticleUrls.BASE_URL + href : href;
    }
}
