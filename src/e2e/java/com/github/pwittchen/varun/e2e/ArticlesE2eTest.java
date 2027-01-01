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
    @DisplayName("Should draw the widgets")
    void shouldDrawTheWidgets() {
        open("/article/" + POLAND);

        page.locator(".article-switch button").nth(1).click();
        assertThat(page.locator(".article-switch button").nth(1).getAttribute("aria-pressed")).isEqualTo("true");
        page.locator("[data-widget='spots-map']").scrollIntoViewIfNeeded();
        page.locator(".article-map.leaflet-container").waitFor();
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
