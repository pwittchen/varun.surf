package com.github.pwittchen.varun.e2e;

import com.microsoft.playwright.Locator;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static com.google.common.truth.Truth.assertThat;

@DisplayName("Articles E2E Tests")
class ArticlesE2eTest extends BaseE2eTest {

    private static final String POLAND = "best-kitesurfing-spots-in-poland";

    private void open(String path) {
        page.navigate(BASE_URL + path);
        waitForPageLoad();
    }

    @Test
    @DisplayName("Should open an article from the list")
    void shouldOpenAnArticleFromTheList() {
        open("/articles");

        assertThat(page.locator("#articlesLink").getAttribute("aria-current")).isEqualTo("page");
        page.locator(".article-card[href$='" + POLAND + "']").click();
        page.waitForURL(BASE_URL + "/article/" + POLAND);

        assertThat(page.locator("h1:not(.header-title)").textContent()).contains("Poland");
    }

    @Test
    @DisplayName("Should speak the language of the address, in the sidebar too")
    void shouldSpeakTheLanguageOfTheAddress() {
        open("/pl/article/" + POLAND);

        page.waitForFunction("document.getElementById('articlesLinkSidebarLabel')?.textContent === 'Artykuły'");
        assertThat(page.locator("#articlesLink").getAttribute("href")).isEqualTo("/pl/articles");
    }

    @Test
    @DisplayName("Should go to the address of the picked language")
    void shouldGoToTheAddressOfThePickedLanguage() {
        open("/article/" + POLAND);

        page.locator("#settingsToggle").click();
        page.locator("#languageToggle .language-button").click();
        page.locator("#languageToggle [data-value='de']").click();

        page.waitForURL(BASE_URL + "/de/article/" + POLAND);
    }

    @Test
    @DisplayName("Should name the article in the header and lead back to the list")
    void shouldNameTheArticleInTheHeader() {
        open("/article/" + POLAND);

        page.locator(".page-title-current").waitFor();
        assertThat(page.locator(".page-title-current").textContent())
                .isEqualTo(page.locator(".article h1").textContent());
        page.locator(".page-title-parent").click();
        page.waitForURL(BASE_URL + "/articles");
        assertThat(page.locator(".article-width-toggle").count()).isEqualTo(0);
    }

    @Test
    @DisplayName("Should widen the text and remember it")
    void shouldWidenTheText() {
        open("/article/" + POLAND);

        Locator toggle = page.locator(".article-width-toggle");
        toggle.waitFor();
        double narrow = page.locator(".article").boundingBox().width;
        toggle.click();
        double wide = page.locator(".article").boundingBox().width;
        assertThat(wide).isGreaterThan(narrow);

        page.reload();
        toggle.waitFor();
        assertThat(page.locator(".article").boundingBox().width).isEqualTo(wide);
        toggle.click();
        assertThat(page.locator(".article").boundingBox().width).isEqualTo(narrow);
    }

    @Test
    @DisplayName("Should draw the widgets")
    void shouldDrawTheWidgets() {
        open("/article/" + POLAND);

        page.locator(".article-switch button").nth(1).click();
        assertThat(page.locator(".article-switch button").nth(1).getAttribute("aria-pressed")).isEqualTo("true");
        page.locator("[data-widget='spots-map']").scrollIntoViewIfNeeded();
        page.locator(".article-map.leaflet-container").waitFor();
    }

    @Test
    @DisplayName("Should show the spots in season as the month changes")
    void shouldShowTheSpotsInSeason() {
        open("/article/when-and-where-to-kitesurf");

        Locator widget = page.locator("[data-widget='season-map']");
        widget.scrollIntoViewIfNeeded();
        page.locator(".article-season-map.leaflet-container .season-marker").first().waitFor();

        widget.locator(".article-slider").fill("0");
        assertThat(widget.locator(".article-season-spots").textContent()).contains("Langebaan");
        widget.locator(".article-slider").fill("9");
        assertThat(widget.locator(".article-slider-value").textContent()).isEqualTo("October");
        assertThat(widget.locator(".article-season-spots").textContent()).contains("Jericoacoara");
        assertThat(widget.locator(".article-season-spots").textContent()).doesNotContain("Langebaan");

        widget.locator(".article-season-months button").nth(6).click();
        assertThat(widget.locator(".article-slider").inputValue()).isEqualTo("6");
        assertThat(widget.locator(".article-slider-value").textContent()).isEqualTo("July");
    }

    @Test
    @DisplayName("Should count the kite size as the sliders move")
    void shouldCountTheKiteSize() {
        open("/article/what-size-kite-do-i-need");

        Locator sliders = page.locator("[data-widget='calculator'] .article-slider");
        sliders.nth(0).fill("20");
        sliders.nth(1).fill("75");

        assertThat(page.locator(".article-calculator-result").textContent()).contains("9 m²");
    }
}
