package com.github.pwittchen.varun.service.articles;

import com.github.pwittchen.varun.service.ai.AnalysisLanguage;
import org.junit.jupiter.api.Test;

import static com.google.common.truth.Truth.assertThat;

class InlineMarkupTest {

    @Test
    void shouldRenderMarkup() {
        assertThat(InlineMarkup.toHtml("**Hel** is *flat*, see [Puck](/spot/puck)", AnalysisLanguage.EN))
                .isEqualTo("<strong>Hel</strong> is <em>flat</em>, see <a href=\"/spot/puck\">Puck</a>");
    }

    @Test
    void shouldEscapeHtmlAndRefuseOtherSchemes() {
        assertThat(InlineMarkup.toHtml("<script> & [x](javascript:alert)", AnalysisLanguage.EN))
                .isEqualTo("&lt;script&gt; &amp; [x](javascript:alert)");
    }

    @Test
    void shouldLeadToTheArticleInTheSameLanguage() {
        assertThat(InlineMarkup.toHtml("[a](/article/x)", AnalysisLanguage.PT_BR))
                .isEqualTo("<a href=\"/pt-br/article/x\">a</a>");
        assertThat(InlineMarkup.toMarkdown("[a](/article/x)", AnalysisLanguage.EN))
                .isEqualTo("[a](https://varun.surf/article/x)");
    }

    @Test
    void shouldOpenOtherWebsitesInANewTab() {
        assertThat(InlineMarkup.toHtml("[a](https://example.com/?a=1&b=2)", AnalysisLanguage.EN))
                .isEqualTo("<a href=\"https://example.com/?a=1&amp;b=2\" target=\"_blank\" rel=\"noopener\">a</a>");
    }

    @Test
    void shouldStripMarkup() {
        assertThat(InlineMarkup.toPlainText("**a** *b* [c](/d)")).isEqualTo("a b c");
    }
}
