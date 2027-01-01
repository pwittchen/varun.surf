package com.github.pwittchen.varun.model.article;

/**
 * What an article is in every language: a row of {@code articles/index.json}.
 *
 * @param slug      address of the article and the name of its file in every language
 * @param published ISO date, e.g. 2027-01-01
 * @param updated   ISO date of the last change to the text
 * @param image     cover, a path under {@code /images}, e.g. {@code spots/500760.jpg}
 */
public record ArticleEntry(String slug, String published, String updated, String image) {
}
