package com.github.pwittchen.varun.service.articles;

import com.github.pwittchen.varun.data.articles.ArticlesDataProvider;
import com.github.pwittchen.varun.data.spots.SpotInfoTranslations;
import com.github.pwittchen.varun.model.article.Article;
import com.github.pwittchen.varun.model.article.ArticleBlock;
import com.github.pwittchen.varun.model.article.ArticleBlock.Picture;
import com.github.pwittchen.varun.model.article.ArticleBlock.Question;
import com.github.pwittchen.varun.model.article.SpotSeason;
import com.github.pwittchen.varun.model.spot.Spot;
import com.github.pwittchen.varun.model.spot.SpotInfo;
import com.github.pwittchen.varun.service.AggregatorService;
import com.github.pwittchen.varun.service.ai.AnalysisLanguage;
import com.google.gson.Gson;
import org.springframework.stereotype.Service;

import java.time.LocalDate;
import java.time.Month;
import java.time.format.DateTimeFormatter;
import java.time.format.FormatStyle;
import java.time.format.TextStyle;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.function.Function;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

import static com.github.pwittchen.varun.service.articles.InlineMarkup.escape;

/**
 * Renders the articles on the server, so that a search engine or an AI assistant that runs no
 * JavaScript reads the whole text: as HTML pages with their metadata, and as Markdown. The
 * widgets are left as placeholders {@code articles.js} fills with live data.
 */
@Service
public class ArticleRenderer {

    private static final String SITE_NAME = "VARUN.SURF";
    private static final String CONTENT_PLACEHOLDER = "{{content}}";
    private static final int WORDS_PER_MINUTE = 200;

    private static final Pattern HTML_LANG = Pattern.compile("(?i)<html lang=\"?[a-z-]+\"?");
    private static final Pattern TITLE = Pattern.compile("(?is)<title[^>]*>.*?</title>");

    /** The facts of a spot, each with the label it is shown under */
    private static final Map<String, Function<SpotInfo, String>> FACTS = facts();

    private static final Map<String, String> COUNTRY_CODES = Arrays.stream(Locale.getISOCountries())
            .collect(Collectors.toMap(
                    code -> Locale.of("", code).getDisplayCountry(Locale.ENGLISH), code -> code, (first, _) -> first));

    // Spelled in spots.json otherwise than in Java
    private static final Map<String, String> OTHER_COUNTRY_CODES = Map.of(
            "Turkey", "TR", "USA", "US", "Czech Republic", "CZ", "Macedonia", "MK");

    private final ArticlesDataProvider articles;
    private final SpotInfoTranslations spotInfo;
    private final AggregatorService aggregatorService;
    // Escapes <, > and &, so the JSON cannot close the <script> it is put in
    private final Gson gson = new Gson();

    public ArticleRenderer(
            ArticlesDataProvider articles,
            SpotInfoTranslations spotInfo,
            AggregatorService aggregatorService
    ) {
        this.articles = articles;
        this.spotInfo = spotInfo;
        this.aggregatorService = aggregatorService;
    }

    private static Map<String, Function<SpotInfo, String>> facts() {
        Map<String, Function<SpotInfo, String>> facts = new LinkedHashMap<>();
        facts.put("type", SpotInfo::type);
        facts.put("bestWind", SpotInfo::bestWind);
        facts.put("experience", SpotInfo::experience);
        facts.put("season", SpotInfo::season);
        facts.put("waterTemp", SpotInfo::waterTemp);
        facts.put("hazards", SpotInfo::hazards);
        return facts;
    }

    // ------------------------------------------------------------------------
    // Pages
    // ------------------------------------------------------------------------

    public String indexPage(String template, AnalysisLanguage language) {
        Map<String, String> labels = articles.labels(language);
        List<Article> all = articles.all(language);

        StringBuilder body = new StringBuilder("<div class=\"article-index\">")
                .append("<h1>").append(escape(labels.get("indexTitle"))).append("</h1>")
                .append("<p class=\"article-lead\">").append(escape(labels.get("indexDescription"))).append("</p>")
                .append(articleCards(all, language, "h2"))
                .append("</div>")
                .append(languageLinks(List.of(AnalysisLanguage.values()), language, ArticleUrls::index));

        List<Map<String, Object>> items = new ArrayList<>();
        for (Article article : all) {
            items.add(listItem(items.size() + 1, article.title(),
                    ArticleUrls.BASE_URL + ArticleUrls.article(article.slug(), language)));
        }
        Map<String, Object> page = jsonLd("CollectionPage");
        page.put("name", labels.get("indexTitle"));
        page.put("description", labels.get("indexDescription"));
        page.put("url", ArticleUrls.BASE_URL + ArticleUrls.index(language));
        page.put("inLanguage", language.code());
        page.put("mainEntity", itemList(items));

        String head = metadata(labels.get("indexTitle"), labels.get("indexDescription"),
                "/logo.png", "website", ArticleUrls.index(language), language)
                + alternates(List.of(AnalysisLanguage.values()), ArticleUrls::index)
                + script(List.of(page));
        return page(template, language, labels.get("indexTitle"), head, body.toString(), "");
    }

    public String articlePage(String template, Article article) {
        AnalysisLanguage language = article.language();
        Map<String, String> labels = articles.labels(language);

        String head = metadata(article.title(), article.text().description(), "/images/" + article.entry().image(),
                "article", ArticleUrls.article(article.slug(), language), language)
                + property("article:published_time", article.entry().published())
                + property("article:modified_time", article.entry().updated())
                + alternates(articles.languages(article.slug()),
                        alternate -> ArticleUrls.article(article.slug(), alternate))
                + "<link rel=\"alternate\" type=\"text/markdown\" href=\""
                + escape(ArticleUrls.BASE_URL + ArticleUrls.markdown(article.slug(), language)) + "\">"
                + script(structuredData(article));

        StringBuilder body = new StringBuilder()
                .append("<nav class=\"article-breadcrumbs\"><a href=\"/\">").append(SITE_NAME).append("</a>")
                .append("<span aria-hidden=\"true\">/</span><a href=\"").append(ArticleUrls.index(language))
                .append("\">").append(escape(labels.get("articles"))).append("</a></nav>")
                .append("<article class=\"article\" id=\"article\">")
                .append("<header><h1>").append(escape(article.title())).append("</h1>")
                .append("<p class=\"article-lead\">").append(escape(article.text().description())).append("</p>")
                .append("<p class=\"article-meta\">").append(escape(labels.get("updated"))).append(" ")
                .append(date(article.entry().updated(), language)).append("<span aria-hidden=\"true\">·</span>")
                .append(escape(readingTime(article, labels))).append("</p></header>")
                .append("<img class=\"article-cover\" src=\"/images/").append(escape(article.entry().image()))
                .append("\" alt=\"").append(escape(article.text().imageAlt()))
                .append("\" width=\"900\" height=\"420\" fetchpriority=\"high\">")
                .append(contents(article, labels));

        int section = 0;
        for (ArticleBlock block : article.text().blocks()) {
            if (ArticleBlock.HEADING.equals(block.type())) {
                section++;
            }
            body.append(block(article, block, section, labels));
        }
        body.append("</article>");

        List<Article> others = articles.all(language).stream()
                .filter(other -> !other.slug().equals(article.slug()))
                .limit(3)
                .toList();
        if (!others.isEmpty()) {
            body.append("<aside class=\"article-more\"><h2>").append(escape(labels.get("moreArticles")))
                    .append("</h2>").append(articleCards(others, language, "h3")).append("</aside>");
        }
        body.append(languageLinks(articles.languages(article.slug()), language,
                alternate -> ArticleUrls.article(article.slug(), alternate)));

        return page(template, language, article.title(), head, body.toString(), article.slug());
    }

    private String page(
            String template, AnalysisLanguage language, String title, String head, String body, String slug
    ) {
        // What articles.js needs: where it is, and the copy of the widgets
        String data = "<script type=\"application/json\" id=\"articleData\">" + gson.toJson(Map.of(
                "slug", slug,
                "language", language.code(),
                "labels", articles.labels(language))) + "</script>";

        String html = HTML_LANG.matcher(template).replaceFirst("<html lang=\"" + language.code() + "\"");
        html = TITLE.matcher(html).replaceFirst(Matcher.quoteReplacement(
                "<title>" + escape(title) + " | " + SITE_NAME + "</title>"));
        return html
                .replace("</head>", head + "</head>")
                .replace(CONTENT_PLACEHOLDER, body + data);
    }

    // ------------------------------------------------------------------------
    // Metadata
    // ------------------------------------------------------------------------

    private String metadata(
            String title, String description, String image, String type, String path, AnalysisLanguage language
    ) {
        String url = ArticleUrls.BASE_URL + path;
        String imageUrl = ArticleUrls.BASE_URL + image;
        return name("description", description)
                + name("robots", "index, follow, max-image-preview:large, max-snippet:-1")
                + "<link rel=\"canonical\" href=\"" + escape(url) + "\">"
                + property("og:type", type)
                + property("og:site_name", SITE_NAME)
                + property("og:url", url)
                + property("og:title", title)
                + property("og:description", description)
                + property("og:image", imageUrl)
                + property("og:locale", language.code().replace('-', '_'))
                + name("twitter:card", "summary_large_image")
                + name("twitter:title", title)
                + name("twitter:description", description)
                + name("twitter:image", imageUrl);
    }

    private String alternates(List<AnalysisLanguage> languages, Function<AnalysisLanguage, String> path) {
        StringBuilder links = new StringBuilder();
        for (AnalysisLanguage language : languages) {
            links.append(alternate(language.code(), path.apply(language)));
        }
        if (languages.contains(AnalysisLanguage.EN)) {
            links.append(alternate("x-default", path.apply(AnalysisLanguage.EN)));
        }
        return links.toString();
    }

    private String alternate(String language, String path) {
        return "<link rel=\"alternate\" hreflang=\"" + language + "\" href=\"" + ArticleUrls.BASE_URL + path + "\">";
    }

    private List<Map<String, Object>> structuredData(Article article) {
        AnalysisLanguage language = article.language();
        Map<String, String> labels = articles.labels(language);
        String url = ArticleUrls.BASE_URL + ArticleUrls.article(article.slug(), language);

        Map<String, Object> publisher = new LinkedHashMap<>();
        publisher.put("@type", "Organization");
        publisher.put("name", SITE_NAME);
        publisher.put("url", ArticleUrls.BASE_URL);
        publisher.put("logo", Map.of("@type", "ImageObject", "url", ArticleUrls.BASE_URL + "/logo.png"));

        Map<String, Object> page = jsonLd("Article");
        page.put("headline", article.title());
        page.put("description", article.text().description());
        page.put("image", ArticleUrls.BASE_URL + "/images/" + article.entry().image());
        page.put("datePublished", article.entry().published());
        page.put("dateModified", article.entry().updated());
        page.put("inLanguage", language.code());
        page.put("mainEntityOfPage", url);
        page.put("author", publisher);
        page.put("publisher", publisher);

        Map<String, Object> breadcrumbs = jsonLd("BreadcrumbList");
        breadcrumbs.put("itemListElement", List.of(
                breadcrumb(1, SITE_NAME, ArticleUrls.BASE_URL + "/"),
                breadcrumb(2, labels.get("articles"), ArticleUrls.BASE_URL + ArticleUrls.index(language)),
                breadcrumb(3, article.title(), url)));

        List<Map<String, Object>> data = new ArrayList<>(List.of(page, breadcrumbs));

        List<Map<String, Object>> spots = new ArrayList<>();
        for (ArticleBlock block : article.text().blocks()) {
            if (ArticleBlock.SPOT.equals(block.type())) {
                spot(block.spot()).ifPresent(spot -> spots.add(listItem(
                        spots.size() + 1, spot.name(), ArticleUrls.BASE_URL + "/spot/" + spot.urlKey())));
            }
        }
        if (!spots.isEmpty()) {
            Map<String, Object> list = itemList(spots);
            list.put("@context", "https://schema.org");
            list.put("name", article.title());
            data.add(list);
        }

        List<Map<String, Object>> questions = article.text().blocks().stream()
                .filter(block -> ArticleBlock.FAQ.equals(block.type()))
                .flatMap(block -> block.questions().stream())
                .map(question -> Map.of(
                        "@type", "Question",
                        "name", question.question(),
                        "acceptedAnswer", Map.of(
                                "@type", "Answer",
                                "text", InlineMarkup.toPlainText(question.answer()))))
                .toList();
        if (!questions.isEmpty()) {
            Map<String, Object> faq = jsonLd("FAQPage");
            faq.put("mainEntity", questions);
            data.add(faq);
        }
        return data;
    }

    private Map<String, Object> jsonLd(String type) {
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("@context", "https://schema.org");
        data.put("@type", type);
        return data;
    }

    private Map<String, Object> itemList(List<Map<String, Object>> items) {
        Map<String, Object> list = new LinkedHashMap<>();
        list.put("@type", "ItemList");
        list.put("numberOfItems", items.size());
        list.put("itemListElement", items);
        return list;
    }

    private Map<String, Object> listItem(int position, String name, String url) {
        return Map.of("@type", "ListItem", "position", position, "name", name, "url", url);
    }

    private Map<String, Object> breadcrumb(int position, String name, String url) {
        return Map.of("@type", "ListItem", "position", position, "name", name, "item", url);
    }

    private String script(List<Map<String, Object>> data) {
        return data.stream()
                .map(item -> "<script type=\"application/ld+json\">" + gson.toJson(item) + "</script>")
                .collect(Collectors.joining());
    }

    private String name(String name, String content) {
        return "<meta name=\"" + name + "\" content=\"" + escape(content) + "\">";
    }

    private String property(String property, String content) {
        return "<meta property=\"" + property + "\" content=\"" + escape(content) + "\">";
    }

    // ------------------------------------------------------------------------
    // Body
    // ------------------------------------------------------------------------

    private String articleCards(List<Article> shown, AnalysisLanguage language, String heading) {
        StringBuilder cards = new StringBuilder("<div class=\"article-cards\">");
        for (Article article : shown) {
            cards.append("<a class=\"article-card\" href=\"").append(ArticleUrls.article(article.slug(), language))
                    .append("\"><img src=\"/images/").append(escape(article.entry().image())).append("\" alt=\"")
                    .append(escape(article.text().imageAlt()))
                    .append("\" width=\"900\" height=\"420\" loading=\"lazy\">")
                    .append("<").append(heading).append(">").append(escape(article.title()))
                    .append("</").append(heading).append("><p>").append(escape(article.text().description()))
                    .append("</p><span class=\"article-meta\">").append(date(article.entry().updated(), language))
                    .append("<span aria-hidden=\"true\">·</span>")
                    .append(escape(readingTime(article, articles.labels(language)))).append("</span></a>");
        }
        return cards.append("</div>").toString();
    }

    /** Plain links to the other languages: a crawler follows these, and not the language switch. */
    private String languageLinks(
            List<AnalysisLanguage> languages, AnalysisLanguage current, Function<AnalysisLanguage, String> path
    ) {
        StringBuilder links = new StringBuilder("<nav class=\"article-languages\">");
        for (AnalysisLanguage language : languages) {
            Locale locale = Locale.forLanguageTag(language.code());
            String name = locale.getDisplayName(locale);
            links.append("<a href=\"").append(path.apply(language)).append("\" hreflang=\"").append(language.code())
                    .append("\" lang=\"").append(language.code()).append("\"")
                    .append(language == current ? " aria-current=\"page\"" : "").append(">")
                    .append(escape(name.substring(0, 1).toUpperCase(locale) + name.substring(1))).append("</a>");
        }
        return links.append("</nav>").toString();
    }

    private String contents(Article article, Map<String, String> labels) {
        StringBuilder rows = new StringBuilder();
        int section = 0;
        for (ArticleBlock block : article.text().blocks()) {
            if (ArticleBlock.HEADING.equals(block.type())) {
                rows.append("<li><a href=\"#section-").append(++section).append("\">")
                        .append(escape(block.text())).append("</a></li>");
            } else if (ArticleBlock.SPOT.equals(block.type())) {
                spot(block.spot()).ifPresent(spot -> rows.append("<li class=\"article-contents-spot\"><a href=\"#")
                        .append(spot.urlKey()).append("\">").append(escape(spot.name())).append("</a></li>"));
            }
        }
        return rows.isEmpty() ? "" : "<details class=\"article-contents\" open><summary>"
                + escape(labels.get("contents")) + "</summary><ul>" + rows + "</ul></details>";
    }

    private String block(Article article, ArticleBlock block, int section, Map<String, String> labels) {
        AnalysisLanguage language = article.language();
        return switch (block.type()) {
            case ArticleBlock.TEXT -> "<p>" + InlineMarkup.toHtml(block.text(), language) + "</p>";
            case ArticleBlock.HEADING -> "<h2 id=\"section-" + section + "\">" + escape(block.text()) + "</h2>";
            case ArticleBlock.TIP ->
                    "<p class=\"article-tip\">" + InlineMarkup.toHtml(block.text(), language) + "</p>";
            case ArticleBlock.LIST -> {
                String tag = block.ordered() ? "ol" : "ul";
                yield block.items().stream()
                        .map(item -> "<li>" + InlineMarkup.toHtml(item, language) + "</li>")
                        .collect(Collectors.joining("", "<" + tag + ">", "</" + tag + ">"));
            }
            case ArticleBlock.IMAGE -> figure(new Picture(block.image(), block.alt(), block.caption()), language);
            case ArticleBlock.GALLERY -> block.images().stream()
                    .map(picture -> figure(picture, language))
                    .collect(Collectors.joining("", "<div class=\"article-gallery\">", "</div>"));
            case ArticleBlock.VIDEO -> "<div class=\"article-video\" data-widget=\"video\" data-video=\""
                    + escape(block.video()) + "\"><a href=\"https://www.youtube.com/watch?v=" + escape(block.video())
                    + "\" target=\"_blank\" rel=\"noopener\">" + escape(block.text()) + "</a></div>";
            case ArticleBlock.SPOT -> spot(block.spot())
                    .map(spot -> spotCard(spot, block, language, labels))
                    .orElse("");
            case ArticleBlock.SPOT_3D -> spot(block.spot())
                    .map(spot -> "<div class=\"article-widget\" data-widget=\"spot-3d\" data-spots=\""
                            + spot.wgId() + "\"></div>")
                    .orElse("");
            case ArticleBlock.SPOTS_TABLE -> table(article, block, labels);
            case ArticleBlock.SPOTS_MAP, ArticleBlock.SPOTS_WIND -> "<div class=\"article-widget\" data-widget=\""
                    + block.type() + "\" data-spots=\"" + spots(article.spotsOf(block)).stream()
                    .map(spot -> String.valueOf(spot.wgId()))
                    .collect(Collectors.joining(",")) + "\"></div>";
            case ArticleBlock.CALCULATOR -> "<div class=\"article-widget\" data-widget=\"calculator\"></div>";
            case ArticleBlock.SEASON_MAP -> "<div class=\"article-widget\" data-widget=\"season-map\" data-seasons=\""
                    + escape(gson.toJson(seasons(language))) + "\"></div>";
            case ArticleBlock.SEASON_TABLE -> seasonTable(language, labels);
            case ArticleBlock.FAQ -> block.questions().stream()
                    .map(question -> question(question, language))
                    .collect(Collectors.joining("", "<div class=\"article-faq\">", "</div>"));
            default -> "";
        };
    }

    private String figure(Picture picture, AnalysisLanguage language) {
        return "<figure><img src=\"/images/" + escape(picture.image()) + "\" alt=\"" + escape(picture.alt())
                + "\" loading=\"lazy\">" + (hasText(picture.caption())
                ? "<figcaption>" + InlineMarkup.toHtml(picture.caption(), language) + "</figcaption>"
                : "") + "</figure>";
    }

    private String question(Question question, AnalysisLanguage language) {
        return "<details><summary><h3>" + escape(question.question()) + "</h3></summary><p>"
                + InlineMarkup.toHtml(question.answer(), language) + "</p></details>";
    }

    private String spotCard(Spot spot, ArticleBlock block, AnalysisLanguage language, Map<String, String> labels) {
        String url = "/spot/" + spot.urlKey();
        String photo = hasText(block.image()) ? "/images/" + block.image() : spot.spotPhotoUrl();
        SpotInfo info = spotInfo.get(spot, language);

        StringBuilder card = new StringBuilder("<section class=\"article-spot\" id=\"").append(spot.urlKey())
                .append("\"><h3><a href=\"").append(url).append("\">").append(escape(spot.name()))
                .append("</a><span>").append(escape(country(spot, language))).append("</span></h3>");
        if (hasText(photo)) {
            card.append("<img src=\"").append(escape(photo)).append("\" alt=\"")
                    .append(escape(hasText(block.alt()) ? block.alt() : spot.name()))
                    .append("\" width=\"900\" height=\"420\" loading=\"lazy\">");
        }
        card.append("<p>").append(InlineMarkup.toHtml(block.text(), language)).append("</p>");
        if (info != null) {
            card.append("<dl>");
            FACTS.forEach((label, fact) -> {
                if (hasText(fact.apply(info))) {
                    card.append("<div><dt>").append(escape(labels.get(label))).append("</dt><dd>")
                            .append(escape(fact.apply(info))).append("</dd></div>");
                }
            });
            card.append("</dl>");
        }
        return card.append("<div class=\"article-live\" data-widget=\"spot\" data-spots=\"").append(spot.wgId())
                .append("\"></div><a class=\"article-button\" href=\"").append(url).append("\">")
                .append(escape(labels.get("openSpot"))).append("</a></section>").toString();
    }

    private String table(Article article, ArticleBlock block, Map<String, String> labels) {
        StringBuilder table = new StringBuilder("<div class=\"article-table\"><table><thead><tr><th>")
                .append(escape(labels.get("spot"))).append("</th>");
        List<String> columns = List.of("type", "bestWind", "experience", "season", "waterTemp");
        columns.forEach(column -> table.append("<th>").append(escape(labels.get(column))).append("</th>"));
        table.append("</tr></thead><tbody>");
        for (Spot spot : spots(article.spotsOf(block))) {
            SpotInfo info = spotInfo.get(spot, article.language());
            table.append("<tr><th><a href=\"/spot/").append(spot.urlKey()).append("\">")
                    .append(escape(spot.name())).append("</a></th>");
            columns.forEach(column -> table.append("<td>")
                    .append(escape(info == null ? "" : FACTS.get(column).apply(info))).append("</td>"));
            table.append("</tr>");
        }
        return table.append("</tbody></table></div>").toString();
    }

    /** A spot of the season map, with what its popup says. */
    private record SeasonRow(String name, String country, String slug, double lat, double lon, String months) {
    }

    private List<SeasonRow> seasons(AnalysisLanguage language) {
        return articles.seasons().stream()
                .flatMap(season -> spot(season.spot()).stream().map(spot -> new SeasonRow(
                        spot.name(), country(spot, language), spot.urlKey(),
                        season.lat(), season.lon(), season.months())))
                .toList();
    }

    private List<String> monthNames(AnalysisLanguage language, TextStyle style) {
        Locale locale = Locale.forLanguageTag(language.code());
        return Arrays.stream(Month.values())
                .map(month -> month.getDisplayName(style, locale))
                .toList();
    }

    /** The season map as a table, for whoever reads the page without JavaScript. */
    private String seasonTable(AnalysisLanguage language, Map<String, String> labels) {
        StringBuilder table = new StringBuilder("<p class=\"article-season-legend\"><span>")
                .append(seasonMark(SpotSeason.PEAK, labels)).append(" ").append(escape(labels.get("peakSeason")))
                .append("</span><span>")
                .append(seasonMark(SpotSeason.GOOD, labels)).append(" ").append(escape(labels.get("goodSeason")))
                .append("</span></p><div class=\"article-table article-season-table\"><table><thead><tr><th>")
                .append(escape(labels.get("spot"))).append("</th>");
        monthNames(language, TextStyle.SHORT_STANDALONE).forEach(month -> table.append("<th>").append(escape(month)).append("</th>"));
        table.append("</tr></thead><tbody>");
        List<String> months = monthNames(language, TextStyle.FULL_STANDALONE);
        for (SpotSeason season : articles.seasons()) {
            spot(season.spot()).ifPresent(spot -> {
                table.append("<tr><th><a href=\"/spot/").append(spot.urlKey()).append("\">")
                        .append(escape(spot.name())).append("</a> <span>").append(escape(country(spot, language)))
                        .append("</span></th>");
                int[] levels = season.levels().toArray();
                for (int month = 0; month < levels.length; month++) {
                    // The header is far away from the last rows, so a dot names its month when pointed at
                    table.append(levels[month] == 0 ? "<td>" : "<td data-month=\"" + escape(months.get(month)) + "\">")
                            .append(seasonMark(levels[month], labels)).append("</td>");
                }
                table.append("</tr>");
            });
        }
        return table.append("</tbody></table></div>").toString();
    }

    private String seasonMark(int level, Map<String, String> labels) {
        return switch (level) {
            case SpotSeason.PEAK -> "<i class=\"season-dot season-peak\" role=\"img\" aria-label=\""
                    + escape(labels.get("peakSeason")) + "\"></i>";
            case SpotSeason.GOOD -> "<i class=\"season-dot season-good\" role=\"img\" aria-label=\""
                    + escape(labels.get("goodSeason")) + "\"></i>";
            default -> "";
        };
    }

    // ------------------------------------------------------------------------
    // Markdown
    // ------------------------------------------------------------------------

    public String indexMarkdown(AnalysisLanguage language) {
        Map<String, String> labels = articles.labels(language);
        StringBuilder md = new StringBuilder("# ").append(labels.get("indexTitle")).append("\n\n")
                .append(labels.get("indexDescription")).append("\n\n");
        for (Article article : articles.all(language)) {
            md.append("- [").append(article.title()).append("](").append(ArticleUrls.BASE_URL)
                    .append(ArticleUrls.markdown(article.slug(), language)).append("): ")
                    .append(article.text().description()).append("\n");
        }
        md.append("\nEvery article is written in: ")
                .append(Arrays.stream(AnalysisLanguage.values())
                        .map(AnalysisLanguage::code)
                        .collect(Collectors.joining(", ")))
                .append(". Pick one with `?language=<code>`.\n");
        return md.toString();
    }

    public String articleMarkdown(Article article) {
        AnalysisLanguage language = article.language();
        Map<String, String> labels = articles.labels(language);
        StringBuilder md = new StringBuilder("# ").append(article.title()).append("\n\n")
                .append("> ").append(article.text().description()).append("\n\n")
                .append("Source: ").append(ArticleUrls.BASE_URL)
                .append(ArticleUrls.article(article.slug(), language)).append("  \n")
                .append("Updated: ").append(article.entry().updated()).append("\n\n");
        for (ArticleBlock block : article.text().blocks()) {
            String rendered = blockMarkdown(article, block, labels);
            if (!rendered.isEmpty()) {
                md.append(rendered).append("\n\n");
            }
        }
        return md.toString().stripTrailing() + "\n";
    }

    private String blockMarkdown(Article article, ArticleBlock block, Map<String, String> labels) {
        AnalysisLanguage language = article.language();
        return switch (block.type()) {
            case ArticleBlock.TEXT -> InlineMarkup.toMarkdown(block.text(), language);
            case ArticleBlock.HEADING -> "## " + block.text();
            case ArticleBlock.TIP -> "> " + InlineMarkup.toMarkdown(block.text(), language);
            case ArticleBlock.LIST -> block.items().stream()
                    .map(item -> (block.ordered() ? "1. " : "- ") + InlineMarkup.toMarkdown(item, language))
                    .collect(Collectors.joining("\n"));
            case ArticleBlock.VIDEO ->
                    "[" + block.text() + "](https://www.youtube.com/watch?v=" + block.video() + ")";
            case ArticleBlock.SPOT -> spot(block.spot())
                    .map(spot -> spotMarkdown(spot, block, language, labels))
                    .orElse("");
            case ArticleBlock.SEASON_TABLE -> seasonMarkdown(language, labels);
            case ArticleBlock.FAQ -> block.questions().stream()
                    .map(question -> "### " + question.question() + "\n\n"
                            + InlineMarkup.toMarkdown(question.answer(), language))
                    .collect(Collectors.joining("\n\n"));
            // The table repeats the facts of the spot cards; pictures and widgets have no text
            default -> "";
        };
    }

    private String seasonMarkdown(AnalysisLanguage language, Map<String, String> labels) {
        StringBuilder md = new StringBuilder("●● ").append(labels.get("peakSeason"))
                .append(", ● ").append(labels.get("goodSeason")).append("\n\n| ").append(labels.get("spot"))
                .append(" | ").append(String.join(" | ", monthNames(language, TextStyle.SHORT_STANDALONE))).append(" |\n|")
                .append("---|".repeat(Month.values().length + 1));
        for (SeasonRow row : seasons(language)) {
            md.append("\n| ").append(row.name()).append(", ").append(row.country()).append(" |");
            row.months().chars().forEach(level -> md.append(" ").append("●".repeat(level - '0')).append(" |"));
        }
        return md.toString();
    }

    private String spotMarkdown(Spot spot, ArticleBlock block, AnalysisLanguage language, Map<String, String> labels) {
        StringBuilder md = new StringBuilder("### ").append(spot.name()).append(", ")
                .append(country(spot, language)).append("\n\n")
                .append(InlineMarkup.toMarkdown(block.text(), language)).append("\n\n");
        SpotInfo info = spotInfo.get(spot, language);
        if (info != null) {
            FACTS.forEach((label, fact) -> {
                if (hasText(fact.apply(info))) {
                    md.append("- ").append(labels.get(label)).append(": ").append(fact.apply(info)).append("\n");
                }
            });
        }
        return md.append("- ").append(labels.get("openSpot")).append(": ").append(ArticleUrls.BASE_URL)
                .append("/spot/").append(spot.urlKey()).append(" (Markdown: ").append(ArticleUrls.BASE_URL)
                .append("/llms/spots/").append(spot.wgId()).append("/wind.md)").toString();
    }

    // ------------------------------------------------------------------------
    // Helpers
    // ------------------------------------------------------------------------

    private Optional<Spot> spot(String slug) {
        return aggregatorService.getSpotByUrlKey(slug);
    }

    private List<Spot> spots(List<String> slugs) {
        return slugs.stream().map(this::spot).flatMap(Optional::stream).toList();
    }

    /** The country in the language of the article, in English when Java knows it by another name. */
    private String country(Spot spot, AnalysisLanguage language) {
        String code = COUNTRY_CODES.getOrDefault(spot.country(), OTHER_COUNTRY_CODES.get(spot.country()));
        return code == null
                ? spot.country()
                : Locale.of("", code).getDisplayCountry(Locale.forLanguageTag(language.code()));
    }

    private String date(String isoDate, AnalysisLanguage language) {
        // British English puts the day first, as the rest of the website does
        Locale locale = language == AnalysisLanguage.EN ? Locale.UK : Locale.forLanguageTag(language.code());
        return "<time datetime=\"" + isoDate + "\">" + LocalDate.parse(isoDate).format(
                DateTimeFormatter.ofLocalizedDate(FormatStyle.LONG).withLocale(locale)) + "</time>";
    }

    private String readingTime(Article article, Map<String, String> labels) {
        int words = article.text().blocks().stream()
                .flatMap(block -> {
                    List<String> texts = new ArrayList<>();
                    texts.add(block.text());
                    if (block.items() != null) {
                        texts.addAll(block.items());
                    }
                    if (block.questions() != null) {
                        block.questions().forEach(question -> {
                            texts.add(question.question());
                            texts.add(question.answer());
                        });
                    }
                    return texts.stream().filter(Objects::nonNull);
                })
                .mapToInt(text -> text.split("\\s+").length)
                .sum();
        return labels.get("readingTime")
                .replace("{minutes}", String.valueOf(Math.max(1, Math.round((float) words / WORDS_PER_MINUTE))));
    }

    private static boolean hasText(String value) {
        return value != null && !value.isBlank();
    }
}
