package com.github.pwittchen.varun.model.spot;

/**
 * One spot's AI analysis in one language.
 *
 * @param text      the analysis itself
 * @param createdAt when it was written, as an ISO-8601 instant
 */
public record AiAnalysis(String text, String createdAt) {
}
