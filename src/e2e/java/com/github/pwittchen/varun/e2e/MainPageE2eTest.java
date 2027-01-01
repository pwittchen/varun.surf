package com.github.pwittchen.varun.e2e;

import com.microsoft.playwright.Locator;
import com.microsoft.playwright.options.WaitForSelectorState;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static com.google.common.truth.Truth.assertThat;

@DisplayName("Main Page E2E Tests")
class MainPageE2eTest extends BaseE2eTest {

    private void navigateToMainPage() {
        page.navigate(BASE_URL);
        waitForPageLoad();
    }

    private void waitForSpotsToLoad() {
        Locator spotsGrid = page.locator("#spotsGrid");
        spotsGrid.waitFor(new Locator.WaitForOptions()
            .setState(WaitForSelectorState.VISIBLE)
            .setTimeout(DEFAULT_TIMEOUT));

        Locator spotCards = page.locator("#spotsGrid .spot-card");
        spotCards.first().waitFor(new Locator.WaitForOptions()
            .setState(WaitForSelectorState.VISIBLE)
            .setTimeout(DEFAULT_TIMEOUT));
    }

    @Test
    @DisplayName("Should load main page with title")
    void shouldLoadMainPageWithTitle() {
        navigateToMainPage();

        assertThat(page.title()).contains("VARUN.SURF");
    }

    @Test
    @DisplayName("Should display spots grid after loading forecasts")
    void shouldDisplaySpotsGridAfterLoadingForecasts() {
        navigateToMainPage();
        waitForSpotsToLoad();

        Locator spotCards = page.locator("#spotsGrid .spot-card");
        assertThat(spotCards.count()).isGreaterThan(0);
    }

    @Test
    @DisplayName("Should switch between grid and list view")
    void shouldSwitchBetweenGridAndListView() {
        navigateToMainPage();
        waitForSpotsToLoad();

        Locator spotsGrid = page.locator("#spotsGrid");
        Locator listViewBtn = page.locator("#listViewBtn");
        Locator gridViewBtn = page.locator("#gridViewBtn");

        String initialClass = spotsGrid.getAttribute("class");
        assertThat(initialClass).isNotNull();
        assertThat(initialClass).contains("spots-grid");

        // Switch to list view
        listViewBtn.click();
        page.waitForTimeout(500);

        String classAfterListClick = spotsGrid.getAttribute("class");
        assertThat(classAfterListClick).isNotNull();
        assertThat(classAfterListClick).contains("spots-list");

        // Switch back to grid view
        gridViewBtn.click();
        page.waitForTimeout(500);

        String classAfterGridClick = spotsGrid.getAttribute("class");
        assertThat(classAfterGridClick).isNotNull();
        assertThat(classAfterGridClick).contains("spots-grid");
    }

    @Test
    @DisplayName("Should switch to map view")
    void shouldSwitchToMapView() {
        navigateToMainPage();
        waitForSpotsToLoad();

        Locator spotsGrid = page.locator("#spotsGrid");
        Locator mapToggle = page.locator("#mapToggle");

        mapToggle.click();

        Locator mapContainer = page.locator("#mapContainer");
        mapContainer.waitFor(new Locator.WaitForOptions()
            .setState(WaitForSelectorState.VISIBLE)
            .setTimeout(DEFAULT_TIMEOUT));

        assertThat(mapContainer.isVisible()).isTrue();

        mapToggle.click();
        page.waitForTimeout(500);

        spotsGrid.waitFor(new Locator.WaitForOptions()
            .setState(WaitForSelectorState.VISIBLE)
            .setTimeout(DEFAULT_TIMEOUT));
        assertThat(spotsGrid.isVisible()).isTrue();
    }

    @Test
    @DisplayName("Should switch to globe view and back to the spots grid")
    void shouldSwitchToGlobeView() {
        navigateToMainPage();
        waitForSpotsToLoad();

        Locator spotsGrid = page.locator("#spotsGrid");
        Locator globeToggle = page.locator("#globeToggle");

        globeToggle.click();

        Locator globeContainer = page.locator("#globeContainer");
        globeContainer.waitFor(new Locator.WaitForOptions()
            .setState(WaitForSelectorState.VISIBLE)
            .setTimeout(DEFAULT_TIMEOUT));

        // The globe paints on three stacked canvases and carries its own controls
        // (the outlines come from a CDN, which the sandboxed run may not reach,
        // so the mechanics are asserted rather than the picture)
        assertThat(page.url()).endsWith("/globe");
        assertThat(globeToggle.getAttribute("class")).contains("active");
        assertThat(spotsGrid.isVisible()).isFalse();
        assertThat(page.locator("#globeContainer canvas.globe-canvas").count()).isEqualTo(3);
        assertThat(page.locator(".globe-toggle-wind").getAttribute("aria-pressed")).isEqualTo("true");
        assertThat(page.locator(".globe-toggle-spots").getAttribute("aria-pressed")).isEqualTo("true");

        globeToggle.click();
        page.waitForTimeout(500);

        spotsGrid.waitFor(new Locator.WaitForOptions()
            .setState(WaitForSelectorState.VISIBLE)
            .setTimeout(DEFAULT_TIMEOUT));
        assertThat(spotsGrid.isVisible()).isTrue();
        assertThat(globeContainer.isVisible()).isFalse();
    }

    @Test
    @DisplayName("Should switch from the globe straight to the map and back")
    void shouldSwitchBetweenGlobeAndMap() {
        page.navigate(BASE_URL + "/globe");
        waitForPageLoad();

        Locator globeContainer = page.locator("#globeContainer");
        globeContainer.waitFor(new Locator.WaitForOptions()
            .setState(WaitForSelectorState.VISIBLE)
            .setTimeout(DEFAULT_TIMEOUT));

        page.locator("#mapToggle").click();
        Locator mapContainer = page.locator("#mapContainer");
        mapContainer.waitFor(new Locator.WaitForOptions()
            .setState(WaitForSelectorState.VISIBLE)
            .setTimeout(DEFAULT_TIMEOUT));

        // One spatial view replaces the other without the spots grid in between
        assertThat(globeContainer.isVisible()).isFalse();
        assertThat(page.locator("#spotsGrid").isVisible()).isFalse();
        assertThat(page.url()).endsWith("/map");

        page.locator("#globeToggle").click();
        globeContainer.waitFor(new Locator.WaitForOptions()
            .setState(WaitForSelectorState.VISIBLE)
            .setTimeout(DEFAULT_TIMEOUT));
        assertThat(mapContainer.isVisible()).isFalse();
        assertThat(page.url()).endsWith("/globe");
    }

    @Test
    @DisplayName("Should hide and show the wind field overlay")
    void shouldToggleWindOverlay() {
        navigateToMainPage();
        waitForSpotsToLoad();

        // Enter map view
        page.locator("#mapToggle").click();
        Locator mapContainer = page.locator("#mapContainer");
        mapContainer.waitFor(new Locator.WaitForOptions()
            .setState(WaitForSelectorState.VISIBLE)
            .setTimeout(DEFAULT_TIMEOUT));

        Locator overlayButton = page.locator(".leaflet-control-wind-overlay .layer-switcher-button");
        overlayButton.waitFor(new Locator.WaitForOptions()
            .setState(WaitForSelectorState.VISIBLE)
            .setTimeout(DEFAULT_TIMEOUT));

        Locator disclaimer = page.locator(".wind-overlay-disclaimer");

        Locator particleCanvas = page.locator("canvas.wind-particle-layer");
        Locator colourWash = page.locator(".wind-field-layer");

        // The map opens with the field on: button lit, both passes present
        // (colour wash + animated canvas), disclaimer visible.
        // (Marker rendering depends on network-resolved coordinates, which are
        // not available in the sandboxed E2E run, so we assert the control mechanics.)
        assertThat(overlayButton.getAttribute("class")).contains("active");
        assertThat(overlayButton.getAttribute("aria-pressed")).isEqualTo("true");
        assertThat(disclaimer.isVisible()).isTrue();
        assertThat(particleCanvas.count()).isEqualTo(1);
        assertThat(colourWash.count()).isEqualTo(1);

        // Hide it: button not lit, disclaimer and both passes removed
        overlayButton.click();
        page.waitForTimeout(300);
        assertThat(overlayButton.getAttribute("class")).doesNotContain("active");
        assertThat(overlayButton.getAttribute("aria-pressed")).isEqualTo("false");
        assertThat(disclaimer.count()).isEqualTo(0);
        assertThat(particleCanvas.count()).isEqualTo(0);
        assertThat(colourWash.count()).isEqualTo(0);

        // Show it again: both passes come back together
        overlayButton.click();
        page.waitForTimeout(300);
        assertThat(overlayButton.getAttribute("class")).contains("active");
        assertThat(overlayButton.getAttribute("aria-pressed")).isEqualTo("true");
        assertThat(disclaimer.isVisible()).isTrue();
        assertThat(particleCanvas.count()).isEqualTo(1);
        assertThat(colourWash.count()).isEqualTo(1);
    }

    @Test
    @DisplayName("Should hide and show spots while the wind field stays on the map")
    void shouldToggleSpotVisibility() {
        navigateToMainPage();
        waitForSpotsToLoad();

        page.locator("#mapToggle").click();
        Locator mapContainer = page.locator("#mapContainer");
        mapContainer.waitFor(new Locator.WaitForOptions()
            .setState(WaitForSelectorState.VISIBLE)
            .setTimeout(DEFAULT_TIMEOUT));

        Locator spotsButton = page.locator(".leaflet-control-spots-toggle .layer-switcher-button");
        spotsButton.waitFor(new Locator.WaitForOptions()
            .setState(WaitForSelectorState.VISIBLE)
            .setTimeout(DEFAULT_TIMEOUT));

        Locator particleCanvas = page.locator("canvas.wind-particle-layer");
        Locator colourWash = page.locator(".wind-field-layer");

        // Spots are on by default, and the field overlay is the default mode
        assertThat(spotsButton.getAttribute("class")).contains("active");
        assertThat(spotsButton.getAttribute("aria-pressed")).isEqualTo("true");
        assertThat(particleCanvas.count()).isEqualTo(1);
        assertThat(colourWash.count()).isEqualTo(1);

        // Hiding the spots leaves the wind field alone on the map
        spotsButton.click();
        page.waitForTimeout(300);
        assertThat(spotsButton.getAttribute("class")).doesNotContain("active");
        assertThat(spotsButton.getAttribute("aria-pressed")).isEqualTo("false");
        assertThat(page.locator(".custom-marker-icon").count()).isEqualTo(0);
        assertThat(page.locator(".map-cluster-icon").count()).isEqualTo(0);
        assertThat(particleCanvas.count()).isEqualTo(1);
        assertThat(colourWash.count()).isEqualTo(1);

        // And bringing them back does not disturb the field either
        spotsButton.click();
        page.waitForTimeout(300);
        assertThat(spotsButton.getAttribute("class")).contains("active");
        assertThat(spotsButton.getAttribute("aria-pressed")).isEqualTo("true");
        assertThat(particleCanvas.count()).isEqualTo(1);
        assertThat(colourWash.count()).isEqualTo(1);
    }

    @Test
    @DisplayName("Should step the map forecast timeline hour by hour and day by day")
    void shouldStepTheMapForecastTimeline() {
        navigateToMainPage();
        waitForSpotsToLoad();

        page.locator("#mapToggle").click();
        Locator mapContainer = page.locator("#mapContainer");
        mapContainer.waitFor(new Locator.WaitForOptions()
            .setState(WaitForSelectorState.VISIBLE)
            .setTimeout(DEFAULT_TIMEOUT));

        // The slider is built from /api/v1/wind, fetched when the map first opens
        Locator timeline = page.locator("#mapContainer .map-timeline");
        timeline.waitFor(new Locator.WaitForOptions()
            .setState(WaitForSelectorState.VISIBLE)
            .setTimeout(DEFAULT_TIMEOUT));

        Locator range = page.locator("#mapContainer .map-timeline-range");
        Locator value = page.locator("#mapContainer .map-timeline-value");
        Locator nextHour = page.locator("#mapContainer .map-timeline-step").last();

        // One step per hour of the forecast grid, with the marks under the slider
        // naming days rather than hours
        int hours = Integer.parseInt(range.getAttribute("max"));
        int marks = page.locator("#mapContainer .map-timeline-tick").count();
        assertThat(hours).isAtLeast(24);
        assertThat(marks).isLessThan(hours);

        // Starts on "now" - the live readings the map has always shown
        assertThat(range.inputValue()).isEqualTo("0");
        assertThat(page.locator("#mapContainer .map-timeline-tick.active").getAttribute("data-step")).isEqualTo("0");
        String nowLabel = value.textContent();

        // One hour forward is one step, and names the hour it landed on
        nextHour.click();
        page.waitForTimeout(300);
        assertThat(range.inputValue()).isEqualTo("1");
        assertThat(value.textContent()).isNotEqualTo(nowLabel);
        assertThat(value.textContent()).contains(":00");

        // A day mark jumps straight to that day, slider and label together
        Locator lastMark = page.locator("#mapContainer .map-timeline-tick").last();
        String lastMarkStep = lastMark.getAttribute("data-step");
        lastMark.click();
        page.waitForTimeout(300);
        assertThat(range.inputValue()).isEqualTo(lastMarkStep);
        assertThat(lastMark.getAttribute("class")).contains("active");

        // And back to now
        page.locator("#mapContainer .map-timeline-tick[data-step='0']").click();
        page.waitForTimeout(300);
        assertThat(range.inputValue()).isEqualTo("0");
        assertThat(value.textContent()).isEqualTo(nowLabel);
    }

    /**
     * Opens the side peek the way the marker popup does. The markers themselves are
     * drawn from coordinates resolved over the network, which a sandboxed run may not
     * have, so the peek is opened through the same global the popup button calls
     * rather than by clicking a marker that may not be on the map.
     *
     * @return the wgId of the spot the peek was opened for
     */
    private int openMapSidePeek() {
        Object wgId = page.evaluate("""
            async () => {
                const spots = await (await fetch('/api/v1/spots')).json();
                const spot = spots.find(s => s.forecast && s.forecast.length > 0) || spots[0];
                window.openMapSidePeek(spot.wgId);
                return spot.wgId;
            }
            """);
        return ((Number) wgId).intValue();
    }

    @Test
    @DisplayName("Should open the spot side peek beside the map and close it again")
    void shouldOpenTheMapSidePeek() {
        page.navigate(BASE_URL + "/map");
        waitForPageLoad();

        Locator mapContainer = page.locator("#mapContainer");
        mapContainer.waitFor(new Locator.WaitForOptions()
            .setState(WaitForSelectorState.VISIBLE)
            .setTimeout(DEFAULT_TIMEOUT));

        int wgId = openMapSidePeek();

        Locator peek = page.locator(".map-side-peek");
        peek.waitFor(new Locator.WaitForOptions()
            .setState(WaitForSelectorState.VISIBLE)
            .setTimeout(DEFAULT_TIMEOUT));

        // The spot, its conditions and its forecast, read without leaving the map
        assertThat(page.locator(".map-side-peek-name").textContent()).isNotEmpty();
        assertThat(page.locator(".map-side-peek .spot-now").count()).isEqualTo(1);
        assertThat(page.locator(".map-side-peek .weather-table tbody tr").count()).isGreaterThan(0);

        // Both ways from the peek to the spot page point at the same one
        String spotHref = page.locator(".map-side-peek-cta").getAttribute("href");
        assertThat(spotHref).matches("/spot/[a-z0-9-]*[a-z][a-z0-9-]*");
        assertThat(page.locator(".map-side-peek-name").getAttribute("href")).isEqualTo(spotHref);

        // The map keeps its own attribution out from under the panel
        assertThat(page.locator(".leaflet-container").getAttribute("class")).contains("map-with-side-peek");

        // Escape closes it, and so does the close button
        page.keyboard().press("Escape");
        peek.waitFor(new Locator.WaitForOptions()
            .setState(WaitForSelectorState.HIDDEN)
            .setTimeout(DEFAULT_TIMEOUT));
        assertThat(page.locator(".leaflet-container").getAttribute("class")).doesNotContain("map-with-side-peek");

        openMapSidePeek();
        peek.waitFor(new Locator.WaitForOptions()
            .setState(WaitForSelectorState.VISIBLE)
            .setTimeout(DEFAULT_TIMEOUT));

        page.locator(".map-side-peek-close").click();
        peek.waitFor(new Locator.WaitForOptions()
            .setState(WaitForSelectorState.HIDDEN)
            .setTimeout(DEFAULT_TIMEOUT));
        assertThat(peek.isVisible()).isFalse();
    }

    @Test
    @DisplayName("Should keep the spot side peek off the mobile layout")
    void shouldKeepTheSidePeekOffTheMobileLayout() {
        page.setViewportSize(390, 844);
        page.navigate(BASE_URL + "/map");
        waitForPageLoad();

        Locator mapContainer = page.locator("#mapContainer");
        mapContainer.waitFor(new Locator.WaitForOptions()
            .setState(WaitForSelectorState.VISIBLE)
            .setTimeout(DEFAULT_TIMEOUT));

        // A panel 360px wide would be the whole screen here, so it is never built -
        // not even when the call that opens it is made directly
        openMapSidePeek();
        page.waitForTimeout(300);
        assertThat(page.locator(".map-side-peek").count()).isEqualTo(0);

        // And no popup offers the button that would call it
        assertThat(page.locator(".map-popup-peek").count()).isEqualTo(0);
    }

    @Test
    @DisplayName("Should link to the other pages from the sidebar")
    void shouldLinkToTheOtherPagesFromTheSidebar() {
        navigateToMainPage();
        waitForPageLoad();

        assertThat(page.locator("#statusLink").getAttribute("href")).isEqualTo("/status");
        assertThat(page.locator("#sourcesLink").getAttribute("href")).isEqualTo("/sources");
        assertThat(page.locator("#mcpLink").getAttribute("href")).isEqualTo("/mcp");
        assertThat(page.locator("#cliLink").getAttribute("href")).isEqualTo("/cli");

        page.locator("#statusLink").click();
        page.waitForLoadState();

        assertThat(page.url()).endsWith("/status");
        Locator statusIndicator = page.locator("#status-indicator");
        statusIndicator.waitFor(new Locator.WaitForOptions()
            .setState(WaitForSelectorState.VISIBLE)
            .setTimeout(DEFAULT_TIMEOUT));
        assertThat(statusIndicator.isVisible()).isTrue();
    }

    @Test
    @DisplayName("Should collapse the sidebar and remember it")
    void shouldCollapseSidebarAndRememberIt() {
        navigateToMainPage();
        waitForPageLoad();

        Locator body = page.locator("body");
        Locator collapseButton = page.locator("#sidebarCollapse");
        Locator label = page.locator("#spotsLinkSidebarLabel");

        assertThat(body.getAttribute("class")).doesNotContain("sidebar-collapsed");
        assertThat(label.isVisible()).isTrue();

        collapseButton.click();
        page.waitForTimeout(500);

        assertThat(body.getAttribute("class")).contains("sidebar-collapsed");
        assertThat(label.isVisible()).isFalse();

        // The collapsed state survives a reload
        navigateToMainPage();
        assertThat(body.getAttribute("class")).contains("sidebar-collapsed");

        collapseButton.click();
        page.waitForTimeout(500);

        assertThat(body.getAttribute("class")).doesNotContain("sidebar-collapsed");
        assertThat(label.isVisible()).isTrue();
    }

    @Test
    @DisplayName("Should open info modal")
    void shouldOpenInfoModal() {
        navigateToMainPage();
        waitForPageLoad();

        Locator infoToggle = page.locator("#infoToggle");
        infoToggle.click();

        Locator appInfoModal = page.locator("#appInfoModal");
        appInfoModal.waitFor(new Locator.WaitForOptions()
            .setState(WaitForSelectorState.VISIBLE)
            .setTimeout(DEFAULT_TIMEOUT));

        assertThat(appInfoModal.isVisible()).isTrue();

        Locator closeButton = page.locator("#appInfoModalClose");
        closeButton.click();

        appInfoModal.waitFor(new Locator.WaitForOptions()
            .setState(WaitForSelectorState.HIDDEN)
            .setTimeout(DEFAULT_TIMEOUT));
        assertThat(appInfoModal.isVisible()).isFalse();
    }

    @Test
    @DisplayName("Should open kite size calculator modal")
    void shouldOpenKiteSizeCalculatorModal() {
        navigateToMainPage();
        waitForPageLoad();

        Locator kiteSizeToggle = page.locator("#kiteSizeToggle");
        kiteSizeToggle.click();

        Locator kiteSizeModal = page.locator("#kiteSizeModal");
        kiteSizeModal.waitFor(new Locator.WaitForOptions()
            .setState(WaitForSelectorState.VISIBLE)
            .setTimeout(DEFAULT_TIMEOUT));

        assertThat(kiteSizeModal.isVisible()).isTrue();

        Locator closeButton = page.locator("#kiteSizeModalClose");
        closeButton.click();

        kiteSizeModal.waitFor(new Locator.WaitForOptions()
            .setState(WaitForSelectorState.HIDDEN)
            .setTimeout(DEFAULT_TIMEOUT));
        assertThat(kiteSizeModal.isVisible()).isFalse();
    }

    @Test
    @DisplayName("Should remember last entered kite size calculator data")
    void shouldRememberLastEnteredKiteSizeCalculatorData() {
        navigateToMainPage();
        waitForPageLoad();

        page.locator("#kiteSizeToggle").click();

        Locator kiteSizeModal = page.locator("#kiteSizeModal");
        kiteSizeModal.waitFor(new Locator.WaitForOptions()
            .setState(WaitForSelectorState.VISIBLE)
            .setTimeout(DEFAULT_TIMEOUT));

        page.locator("#windSpeed").fill("18");
        page.locator("#riderWeight").fill("80");
        page.locator("#skillLevel").selectOption("intermediate-flat");
        page.locator("#calculateBtn").click();

        page.locator("#kiteSizeModalClose").click();
        kiteSizeModal.waitFor(new Locator.WaitForOptions()
            .setState(WaitForSelectorState.HIDDEN)
            .setTimeout(DEFAULT_TIMEOUT));

        navigateToMainPage();
        page.locator("#kiteSizeToggle").click();
        kiteSizeModal.waitFor(new Locator.WaitForOptions()
            .setState(WaitForSelectorState.VISIBLE)
            .setTimeout(DEFAULT_TIMEOUT));

        assertThat(page.locator("#windSpeed").inputValue()).isEqualTo("18");
        assertThat(page.locator("#riderWeight").inputValue()).isEqualTo("80");
        assertThat(page.locator("#skillLevel").inputValue()).isEqualTo("intermediate-flat");
    }

    @Test
    @DisplayName("Should filter spots by search")
    void shouldFilterSpotsBySearch() {
        navigateToMainPage();
        waitForSpotsToLoad();

        Locator spotCards = page.locator("#spotsGrid .spot-card");
        int initialCount = spotCards.count();

        Locator searchInput = page.locator("#searchInput");
        searchInput.fill("Hel");

        page.waitForTimeout(1000);

        Locator visibleCards = page.locator("#spotsGrid .spot-card:visible");
        int filteredCount = visibleCards.count();

        assertThat(filteredCount).isAtMost(initialCount);
    }

    @Test
    @DisplayName("Should offer a way out when no spot matches the search")
    void shouldOfferAWayOutWhenNoSpotMatchesTheSearch() {
        navigateToMainPage();
        waitForSpotsToLoad();

        // Markup in the query has to come back as text
        String query = "<b>nosuchspot</b>";
        page.locator("#searchInput").fill(query);

        Locator emptyState = page.locator("#spotsGrid .empty-state");
        emptyState.waitFor(new Locator.WaitForOptions().setTimeout(DEFAULT_TIMEOUT));
        assertThat(emptyState.textContent()).contains(query);

        emptyState.locator("button").first().click();
        waitForSpotsToLoad();

        assertThat(emptyState.count()).isEqualTo(0);
        assertThat(page.locator("#searchInput").inputValue()).isEmpty();
    }

    @Test
    @DisplayName("Should lead from an unknown country back to all spots")
    void shouldLeadFromAnUnknownCountryBackToAllSpots() {
        page.navigate(BASE_URL + "/country/atlantis");

        Locator emptyState = page.locator("#spotsGrid .empty-state");
        emptyState.waitFor(new Locator.WaitForOptions().setTimeout(DEFAULT_TIMEOUT));
        assertThat(emptyState.textContent()).contains("atlantis");

        emptyState.locator("button").click();
        waitForSpotsToLoad();

        assertThat(page.url()).doesNotContain("/country/");
    }

    @Test
    @DisplayName("Should suggest spots while searching and open the one picked")
    void shouldSuggestSpotsWhileSearchingAndOpenTheOnePicked() {
        navigateToMainPage();
        waitForSpotsToLoad();

        Locator searchInput = page.locator("#searchInput");
        Locator suggestions = page.locator("#searchResults .spot-search-option");
        searchInput.fill("jasta");
        suggestions.first().waitFor(new Locator.WaitForOptions().setTimeout(DEFAULT_TIMEOUT));
        assertThat(suggestions.first().textContent()).contains("Jastarnia");

        // Enter alone keeps the filter and puts the suggestions away
        searchInput.press("Enter");
        assertThat(page.locator("#searchResults.open").count()).isEqualTo(0);
        assertThat(page.url()).doesNotContain("/spot/");

        searchInput.fill("jastar");
        suggestions.first().waitFor(new Locator.WaitForOptions().setTimeout(DEFAULT_TIMEOUT));
        searchInput.press("ArrowDown");
        searchInput.press("Enter");
        page.waitForURL("**/spot/*");
    }

    @Test
    @DisplayName("Should focus search input with the slash shortcut")
    void shouldFocusSearchInputWithSlashShortcut() {
        navigateToMainPage();
        waitForSpotsToLoad();

        Locator searchShortcut = page.locator("#searchShortcut");
        assertThat(searchShortcut.isVisible()).isTrue();
        assertThat(searchShortcut.textContent().trim()).isEqualTo("/");

        page.evaluate("() => document.activeElement && document.activeElement.blur()");
        page.keyboard().press("/");
        page.waitForTimeout(200);

        Locator searchInput = page.locator("#searchInput");
        assertThat(searchInput.evaluate("el => el === document.activeElement")).isEqualTo(true);
        // the slash focuses the field instead of being typed into it
        assertThat(searchInput.inputValue()).isEmpty();
        // and the hint gives way once the field is focused
        assertThat(searchShortcut.isVisible()).isFalse();
    }

    @Test
    @DisplayName("Should toggle theme")
    void shouldToggleTheme() {
        navigateToMainPage();
        waitForPageLoad();

        Locator themeToggle = page.locator("#themeToggle");
        assertThat(themeToggle.isVisible()).isFalse();

        page.locator("#settingsToggle").click();
        String initialTheme = page.locator("html").getAttribute("data-theme");
        themeToggle.click();
        assertThat(page.locator("html").getAttribute("data-theme")).isNotEqualTo(initialTheme);

        themeToggle.click();
        assertThat(page.locator("html").getAttribute("data-theme")).isEqualTo(initialTheme);

        page.keyboard().press("Escape");
        assertThat(themeToggle.isVisible()).isFalse();
    }

    @Test
    @DisplayName("Should open a spot from the command palette")
    void shouldOpenSpotFromCommandPalette() {
        navigateToMainPage();
        waitForSpotsToLoad();

        page.keyboard().press("Control+k");
        Locator input = page.locator("#commandPaletteInput");
        input.waitFor();
        input.fill("Podersdorf");
        page.locator(".palette-item").first().waitFor();
        assertThat(page.locator(".palette-item[aria-selected='true'] .palette-item-label").textContent())
            .contains("Podersdorf");

        page.keyboard().press("Enter");
        page.waitForURL("**/spot/**");
    }

    @Test
    @DisplayName("Should walk the spots and switch views from the keyboard")
    void shouldWalkSpotsAndSwitchViewsFromKeyboard() {
        navigateToMainPage();
        waitForSpotsToLoad();

        page.keyboard().press("j");
        page.keyboard().press("j");
        assertThat(page.evaluate("() => [...document.querySelectorAll('.spot-card')].indexOf(document.activeElement)"))
            .isEqualTo(1);

        page.keyboard().press("f");
        assertThat(page.locator(".spot-card .favorite-icon.favorited").count()).isEqualTo(1);

        page.keyboard().press("g");
        page.keyboard().press("l");
        page.locator("#spotsGrid.spots-list").waitFor();
        assertThat(page.locator("#listViewBtn").getAttribute("aria-pressed")).isEqualTo("true");
    }

    @Test
    @DisplayName("Should open country dropdown and filter")
    void shouldOpenCountryDropdownAndFilter() {
        navigateToMainPage();
        waitForSpotsToLoad();

        Locator dropdownButton = page.locator("#dropdownButton");
        dropdownButton.click();

        Locator dropdownMenu = page.locator("#dropdownMenu");
        dropdownMenu.waitFor(new Locator.WaitForOptions()
            .setState(WaitForSelectorState.VISIBLE)
            .setTimeout(DEFAULT_TIMEOUT));

        assertThat(dropdownMenu.isVisible()).isTrue();

        Locator firstOption = dropdownMenu.locator(".dropdown-option").first();
        firstOption.click();

        page.waitForTimeout(1000);
    }
}