package com.github.pwittchen.varun.model.article;

import java.util.List;

/**
 * An article in one language: the content of {@code articles/<language>/<slug>.json}.
 */
public record ArticleText(String title, String description, String imageAlt, List<ArticleBlock> blocks) {
}
