package com.github.pwittchen.varun.service.ai;

import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.regex.Pattern;

import static com.google.common.truth.Truth.assertThat;

class AnalysisLanguageTest {

    @Test
    void shouldCoverEveryLanguageOfTheWebsite() throws IOException {
        // A language missing here would answer the website's request with a 400
        var source = Files.readString(Path.of("src/frontend/js/common/languages.js"));
        var websiteCodes = Pattern.compile("\\{code: '([\\w-]+)'")
                .matcher(source)
                .results()
                .map(match -> match.group(1))
                .toList();

        var codes = Arrays.stream(AnalysisLanguage.values()).map(AnalysisLanguage::code).toList();

        assertThat(codes).containsExactlyElementsIn(websiteCodes);
    }

    @Test
    void shouldResolveLanguageTags() {
        assertThat(AnalysisLanguage.fromTag("de-AT").orElseThrow()).isEqualTo(AnalysisLanguage.DE);
        assertThat(AnalysisLanguage.fromTag("PL").orElseThrow()).isEqualTo(AnalysisLanguage.PL);
        assertThat(AnalysisLanguage.fromTag("pt-BR").orElseThrow()).isEqualTo(AnalysisLanguage.PT_BR);
        assertThat(AnalysisLanguage.fromTag("pt_br").orElseThrow()).isEqualTo(AnalysisLanguage.PT_BR);
        assertThat(AnalysisLanguage.fromTag("pt").orElseThrow()).isEqualTo(AnalysisLanguage.PT);
        assertThat(AnalysisLanguage.fromTag("pt-PT").orElseThrow()).isEqualTo(AnalysisLanguage.PT);
        assertThat(AnalysisLanguage.fromTag("-").isPresent()).isFalse();
        assertThat(AnalysisLanguage.fromTag("ja").isPresent()).isFalse();
        assertThat(AnalysisLanguage.fromTag("").isPresent()).isFalse();
        assertThat(AnalysisLanguage.fromTag(null).isPresent()).isFalse();
    }
}
