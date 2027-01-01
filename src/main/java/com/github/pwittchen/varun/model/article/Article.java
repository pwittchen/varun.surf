package com.github.pwittchen.varun.model.article;

import com.github.pwittchen.varun.service.ai.AnalysisLanguage;

import java.util.List;
import java.util.Objects;
import java.util.stream.Stream;

/**
 * An article in one language.
 */
public record Article(ArticleEntry entry, AnalysisLanguage language, ArticleText text) {

    public String slug() {
        return entry.slug();
    }

    public String title() {
        return text.title();
    }

    /** Slugs of every spot the article shows, in the order they first appear. */
    public List<String> spots() {
        return text.blocks().stream()
                .flatMap(block -> Stream.concat(
                        Stream.ofNullable(block.spot()),
                        Stream.ofNullable(block.spots()).flatMap(List::stream)))
                .distinct()
                .toList();
    }

    /** The spots a widget shows: the ones it names, or every spot with a card of its own. */
    public List<String> spotsOf(ArticleBlock widget) {
        if (widget.spots() != null) {
            return widget.spots();
        }
        return text.blocks().stream().map(ArticleBlock::spot).filter(Objects::nonNull).distinct().toList();
    }
}
