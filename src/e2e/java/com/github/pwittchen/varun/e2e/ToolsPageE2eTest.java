package com.github.pwittchen.varun.e2e;

import com.microsoft.playwright.Locator;
import com.microsoft.playwright.options.WaitForSelectorState;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.List;

import static com.google.common.truth.Truth.assertThat;

@DisplayName("Tools Page E2E Tests")
class ToolsPageE2eTest extends BaseE2eTest {

    private void navigateToToolsPage() {
        page.navigate(BASE_URL + "/tools");
        waitForPageLoad();
    }

    @Test
    @DisplayName("Should load tools page with title")
    void shouldLoadToolsPageWithTitle() {
        navigateToToolsPage();

        assertThat(page.title()).contains("Tools");
    }

    @Test
    @DisplayName("Should display resolved sse endpoint and install command")
    void shouldDisplayResolvedSseEndpointAndInstallCommand() {
        navigateToToolsPage();

        Locator endpoint = page.locator("#mcp-endpoint-url");
        endpoint.waitFor(new Locator.WaitForOptions()
            .setState(WaitForSelectorState.VISIBLE)
            .setTimeout(DEFAULT_TIMEOUT));

        Locator installCmd = page.locator("#mcp-install-cmd");

        assertThat(endpoint.textContent()).isEqualTo(BASE_URL + "/mcp/sse");
        assertThat(installCmd.textContent()).contains("claude mcp add");
        assertThat(installCmd.textContent()).contains(BASE_URL + "/mcp/sse");
    }

    @Test
    @DisplayName("Should display json configuration")
    void shouldDisplayJsonConfiguration() {
        navigateToToolsPage();

        Locator jsonConfig = page.locator("#mcp-json-config");
        jsonConfig.waitFor(new Locator.WaitForOptions()
            .setState(WaitForSelectorState.VISIBLE)
            .setTimeout(DEFAULT_TIMEOUT));

        String content = jsonConfig.textContent();
        assertThat(content).contains("mcpServers");
        assertThat(content).contains("varun-surf");
        assertThat(content).contains(BASE_URL + "/mcp/sse");
    }

    @Test
    @DisplayName("Should list all available mcp tools")
    void shouldListAllAvailableMcpTools() {
        navigateToToolsPage();

        Locator tools = page.locator("#mcp-tools-card .mcp-tool-name");
        tools.first().waitFor(new Locator.WaitForOptions()
            .setState(WaitForSelectorState.VISIBLE)
            .setTimeout(DEFAULT_TIMEOUT));

        assertThat(tools.count()).isEqualTo(8);
        assertThat(tools.allTextContents()).containsExactly(
            "list_spots",
            "get_spot",
            "get_wind_forecast",
            "find_spot_by_name",
            "find_windy_spots",
            "list_countries",
            "get_spots_by_country",
            "get_status"
        );
    }

    @Test
    @DisplayName("Should have copy buttons for configuration")
    void shouldHaveCopyButtonsForConfiguration() {
        navigateToToolsPage();

        Locator copyButtons = page.locator(".mcp-copy-btn");
        copyButtons.first().waitFor(new Locator.WaitForOptions()
            .setState(WaitForSelectorState.VISIBLE)
            .setTimeout(DEFAULT_TIMEOUT));

        assertThat(copyButtons.count()).isEqualTo(5);
    }

    @Test
    @DisplayName("Should display llms.txt section with markdown endpoints")
    void shouldDisplayLlmsTxtSectionWithMarkdownEndpoints() {
        navigateToToolsPage();

        Locator llmsUrl = page.locator("#mcp-llms-url");
        llmsUrl.waitFor(new Locator.WaitForOptions()
            .setState(WaitForSelectorState.VISIBLE)
            .setTimeout(DEFAULT_TIMEOUT));

        assertThat(llmsUrl.textContent()).isEqualTo(BASE_URL + "/llms.txt");

        Locator endpoints = page.locator("#llms .mcp-tool-name");
        assertThat(endpoints.allTextContents()).containsExactly(
            "/llms.txt",
            "/llms/spots.md",
            "/llms/spots/{wgId}.md",
            "/llms/spots/{wgId}/wind.md",
            "/llms/wind.md",
            "/llms/countries.md",
            "/llms/countries/{slug}.md"
        );
    }

    @Test
    @DisplayName("Should display the CLI install command and examples")
    void shouldDisplayTheCliInstallCommandAndExamples() {
        navigateToToolsPage();

        Locator installCmd = page.locator("#cli-install-cmd");
        installCmd.waitFor(new Locator.WaitForOptions()
            .setState(WaitForSelectorState.VISIBLE)
            .setTimeout(DEFAULT_TIMEOUT));

        assertThat(installCmd.textContent()).isEqualTo("curl -fsSL " + BASE_URL + "/cli/install.sh | sh");
        assertThat(page.locator("#cli-examples").textContent().split("\n").length).isGreaterThan(1);
        assertThat(page.locator("#cli-examples").textContent()).contains("varun wind jastarnia");
    }

    @Test
    @DisplayName("Should lead the old mcp and cli addresses to their sections")
    void shouldLeadTheOldMcpAndCliAddressesToTheirSections() {
        for (String section : List.of("mcp", "cli")) {
            page.navigate(BASE_URL + "/" + section);
            waitForPageLoad();

            assertThat(page.url()).isEqualTo(BASE_URL + "/tools#" + section);
            assertThat(page.locator("#" + section).isVisible()).isTrue();
        }
    }

    @Test
    @DisplayName("Should have the sidebar with the current page highlighted")
    void shouldHaveTheSidebarWithTheCurrentPageHighlighted() {
        navigateToToolsPage();

        Locator links = page.locator("#sideMenu .sidebar-link");
        links.first().waitFor(new Locator.WaitForOptions()
            .setState(WaitForSelectorState.VISIBLE)
            .setTimeout(DEFAULT_TIMEOUT));

        assertThat(links.evaluateAll("nodes => nodes.map(n => n.getAttribute('href'))"))
            .isEqualTo(List.of("https://play.google.com/store/apps/details?id=surf.varun.app",
                "/status", "/sources", "/tools"));

        Locator active = page.locator("#sideMenu [aria-current='page']");
        assertThat(active.count()).isEqualTo(1);
        assertThat(active.getAttribute("href")).isEqualTo("/tools");
    }
}
