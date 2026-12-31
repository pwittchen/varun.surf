package com.github.pwittchen.varun.service.ai;

import java.util.Arrays;
import java.util.Locale;
import java.util.Optional;

/**
 * The languages an analysis can be written in, which are the languages of the
 * website: keep in sync with {@code src/frontend/js/common/languages.js}.
 */
public enum AnalysisLanguage {
    EN("en", "English"),
    PL("pl", "Polish"),
    DE("de", "German"),
    ES("es", "European Spanish"),
    PT("pt", "European Portuguese"),
    PT_BR("pt-BR", "Brazilian Portuguese"),
    IT("it", "Italian"),
    FR("fr", "French"),
    DA("da", "Danish"),
    SV("sv", "Swedish"),
    NL("nl", "Dutch"),
    CS("cs", "Czech"),
    NO("no", "Norwegian Bokmål"),
    EL("el", "Greek"),
    HR("hr", "Croatian"),
    ET("et", "Estonian"),
    LT("lt", "Lithuanian"),
    LV("lv", "Latvian");

    private final String code;
    // The name the model is told to write in
    private final String promptName;

    AnalysisLanguage(String code, String promptName) {
        this.code = code;
        this.promptName = promptName;
    }

    public String code() {
        return code;
    }

    public String promptName() {
        return promptName;
    }

    /**
     * The regional variant when there is one ("pt-BR"), otherwise the language
     * whatever its region.
     *
     * @param tag a language code or tag, e.g. "de" or "de-AT"
     * @return empty when the language is not supported
     */
    public static Optional<AnalysisLanguage> fromTag(String tag) {
        if (tag == null) {
            return Optional.empty();
        }
        String[] subtags = tag.toLowerCase(Locale.ROOT).split("[-_]");
        String primary = subtags.length > 0 ? subtags[0] : "";
        Optional<AnalysisLanguage> variant = subtags.length > 1
                ? fromCode(primary + "-" + subtags[1])
                : Optional.empty();
        return variant.or(() -> fromCode(primary));
    }

    private static Optional<AnalysisLanguage> fromCode(String code) {
        return Arrays.stream(values())
                .filter(language -> language.code.equalsIgnoreCase(code))
                .findFirst();
    }
}
