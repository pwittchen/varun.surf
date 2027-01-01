// ============================================================================
// APP SHELL
// One source of truth for the chrome every page shares: the sidebar and the two
// modals it opens (about + kite size calculator). Pages render it on load and
// then wire the behaviour they can offer — the main page acts on its spot list
// in place, the others hand the mode over and navigate back to it.
// ============================================================================

import * as api from './api.js';
import { PLAY_STORE_URL } from './androidApp.js';
import { THEME_ICON_MOON, THEME_ICON_SUN } from './constants.js';
import { LANGUAGES } from './languages.js';
import { setupLanguageSelect } from './languageSelect.js';
import { buildArticlesUrl } from './routing.js';
import * as state from './state.js';
import * as translations from './translations.js';

// The Google Play mark, in its own four colours in both themes
const PLAY_ICON_SVG = `<svg class="icon play-icon" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" aria-hidden="true">
    <path fill="#00c3ff" d="M3.6,1.8,13.4,12,3.6,22.2A1.24,1.24,0,0,1,3,21.1V2.9A1.24,1.24,0,0,1,3.6,1.8Z"/>
    <path fill="#00e676" d="M3.6,1.8A1.4,1.4,0,0,1,5,1.9L16.6,8.6,13.4,12Z"/>
    <path fill="#ff3d00" d="M3.6,22.2,13.4,12l3.2,3.4L5,22.1A1.4,1.4,0,0,1,3.6,22.2Z"/>
    <path fill="#ffc400" d="M16.6,8.6l3.7,2.1a1.5,1.5,0,0,1,0,2.6l-3.7,2.1L13.4,12Z"/>
</svg>`;

const SIDEBAR_HTML = `
<div class="sidebar-brand" id="sidebarBrand">
    <span class="header-logo" id="headerLogo">
        <img src="/logo.png" alt="VARUN.SURF Logo" class="header-logo-dark">
        <img src="/logo-light.png" alt="VARUN.SURF Logo" class="header-logo-light">
    </span>
    <h1 class="header-title"><span id="headerTitle">VARUN.SURF</span></h1>
</div>
<nav class="sidebar-nav">
    <button type="button" class="theme-toggle palette-toggle" id="commandPaletteToggle" aria-haspopup="dialog">
        <svg class="icon" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
            <circle cx="11" cy="11" r="7"/>
            <path d="m20 20-4-4"/>
        </svg>
        <span class="sidebar-label" id="commandPaletteToggleSidebarLabel">Jump to…</span>
        <kbd class="palette-toggle-key" id="commandPaletteKey" aria-hidden="true">⌘K</kbd>
    </button>
    <div class="sidebar-section">
        <a class="theme-toggle sidebar-home" id="spotsLink" href="/">
            <svg class="icon" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M3 8h11a3 3 0 1 0-3-3"/>
                <path d="M3 12h15a3 3 0 1 1-3 3"/>
                <path d="M3 16h7a2.5 2.5 0 1 1-2.5 2.5"/>
            </svg>
            <span class="sidebar-label" id="spotsLinkSidebarLabel">Spots</span>
        </a>
        <button class="theme-toggle map-toggle sidebar-item" id="mapToggle" title="Map view">
            <svg class="icon" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M14.1 5.55a2 2 0 0 0 1.8 0l3.65-1.83A1 1 0 0 1 21 4.62v12.76a1 1 0 0 1-.55.9l-4.55 2.27a2 2 0 0 1-1.8 0l-4.2-2.1a2 2 0 0 0-1.8 0l-3.65 1.83A1 1 0 0 1 3 19.38V6.62a1 1 0 0 1 .55-.9L8.1 3.45a2 2 0 0 1 1.8 0z"/><path d="M15 5.76v15M9 3.24v15"/></svg>
            <span class="map-label" id="mapToggleLabel">Map</span>
            <span class="sidebar-label" id="mapToggleSidebarLabel">Map</span>
        </button>
        <button class="theme-toggle globe-toggle desktop-only sidebar-item" id="globeToggle" title="Globe view">
            <svg class="icon" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <circle cx="12" cy="12" r="10"/>
                <path d="M2 12h20"/>
                <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>
            </svg>
            <span class="sidebar-label" id="globeToggleSidebarLabel">Globe</span>
        </button>
        <button class="theme-toggle desktop-only sidebar-item" id="randomSpotToggle" title="Open random spot">
            <svg class="icon" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="3"/><path d="M8 8h.01M16 8h.01M12 12h.01M8 16h.01M16 16h.01"/></svg>
            <span class="sidebar-label" id="randomSpotToggleSidebarLabel">Random spot</span>
        </button>
        <button class="theme-toggle sidebar-item" id="kiteSizeToggle" title="Kite/Board Size Calculator">
            <svg class="icon" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect x="4" y="2.5" width="16" height="19" rx="2.5"/><path d="M8 7h8M8 12h.01M12 12h.01M16 12h.01M8 17h.01M12 17h.01M16 17h.01"/></svg>
            <span class="sidebar-label" id="kiteSizeToggleSidebarLabel">Calculator</span>
        </button>
        <a class="theme-toggle sidebar-item sidebar-link" id="articlesLink" href="/articles" title="Articles">
            <svg class="icon" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M12 6.5C10 5 7 4.5 3 4.5v14c4 0 7 .5 9 2 2-1.5 5-2 9-2v-14c-4 0-7 .5-9 2zM12 6.5v14"/></svg>
            <span class="sidebar-label" id="articlesLinkSidebarLabel">Articles</span>
            <span class="drawer-label" id="articlesLinkLabel">Articles</span>
        </a>
    </div>
    <!-- How the spots list is shown and filtered. The main page mounts these in
         its header toolbar (mountModes); elsewhere they have no list to act on
         and are only reached through the mobile drawer. -->
    <div class="sidebar-section sidebar-modes" id="sidebarModes">
        <button class="theme-toggle view-toggle sidebar-item" id="gridViewBtn" title="Grid view">
            <svg class="icon" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.5"/></svg>
            <span class="sidebar-label" id="gridViewBtnSidebarLabel">Grid</span>
        </button>
        <button class="theme-toggle view-toggle sidebar-item" id="listViewBtn" title="List view">
            <svg class="icon" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M8.5 6H21M8.5 12H21M8.5 18H21M3.5 6h.01M3.5 12h.01M3.5 18h.01"/></svg>
            <span class="sidebar-label" id="listViewBtnSidebarLabel">List</span>
        </button>
        <button class="theme-toggle sidebar-item sidebar-toggle" id="favoritesToggle" role="switch" aria-checked="false" title="View favorites">
            <svg class="icon" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">
                <path d="M12 3.6l2.6 5.27 5.81.84-4.2 4.1.99 5.79L12 16.87 6.8 19.6l.99-5.79-4.2-4.1 5.81-.84z"/>
            </svg>
            <span class="sidebar-label" id="favoritesToggleSidebarLabel">Favorites</span>
            <span class="sidebar-switch" aria-hidden="true"></span>
        </button>
        <button class="theme-toggle firing-toggle sidebar-item sidebar-toggle" id="firingSortToggle" role="switch" aria-checked="false" title="Sort by strongest wind now">
            <svg class="icon" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.07-2.14-.22-4.05 2-6 .5 2.5 2 4.9 4 6.5s3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.15.43-2.29 1-3a2.5 2.5 0 0 0 2.5 2.5z"/></svg>
            <span class="sidebar-label" id="firingSortToggleSidebarLabel">Firing now</span>
            <span class="sidebar-switch" aria-hidden="true"></span>
        </button>
        <button class="theme-toggle live-stations-toggle sidebar-item sidebar-toggle" id="liveStationsToggle" role="switch" aria-checked="false" title="Live stations only">
            <svg class="icon" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="2"/><path d="M7.8 16.2a6 6 0 0 1 0-8.4M16.2 7.8a6 6 0 0 1 0 8.4M4.9 19.1a10 10 0 0 1 0-14.2M19.1 4.9a10 10 0 0 1 0 14.2"/></svg>
            <span class="sidebar-label" id="liveStationsToggleSidebarLabel">Live stations</span>
            <span class="sidebar-switch" aria-hidden="true"></span>
        </button>
    </div>
    <div class="sidebar-section">
        <a class="theme-toggle sidebar-item sidebar-link" id="androidAppLink" href="${PLAY_STORE_URL}" target="_blank" rel="noopener" title="Get the Android app on Google Play">
            ${PLAY_ICON_SVG}
            <span class="sidebar-label" id="androidAppLinkSidebarLabel">Android app</span>
            <span class="drawer-label" id="androidAppLinkLabel">Get it on Google Play</span>
        </a>
        <a class="theme-toggle sidebar-link" id="statusLink" href="/status" title="System status and stats">
            <svg class="icon" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M6 20v-6M12 20V10M18 20V4"/></svg>
            <span class="sidebar-label" id="statusLinkSidebarLabel">Status</span>
        </a>
        <a class="theme-toggle sidebar-link" id="sourcesLink" href="/sources" title="Data sources">
            <svg class="icon" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="m12 3 9 4.5-9 4.5-9-4.5z"/><path d="m3 12 9 4.5 9-4.5"/><path d="m3 16.5 9 4.5 9-4.5"/></svg>
            <span class="sidebar-label" id="sourcesLinkSidebarLabel">Sources</span>
        </a>
        <a class="theme-toggle sidebar-link" id="mcpLink" href="/mcp" title="MCP server for AI assistants">
            <svg class="icon" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">
                <path d="M9 2.5V8M15 2.5V8M18 8v4.5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8zM12 16.5v5"/>
            </svg>
            <span class="sidebar-label" id="mcpLinkSidebarLabel">MCP</span>
        </a>
        <a class="theme-toggle sidebar-link" id="cliLink" href="/cli" title="Command-line client">
            <svg class="icon" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">
                <path d="m4 17 6-6-6-6M12 19h8"/>
            </svg>
            <span class="sidebar-label" id="cliLinkSidebarLabel">CLI</span>
        </a>
        <button class="theme-toggle info-toggle sidebar-item" id="infoToggle" title="About VARUN.SURF">
            <svg class="icon" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 16.5V12M12 8h.01"/></svg>
            <span class="info-label" id="infoToggleLabel">Info</span>
            <span class="sidebar-label" id="infoToggleSidebarLabel">Info</span>
        </button>
    </div>
</nav>
<div class="sidebar-footer">
    <button type="button" class="theme-toggle" id="settingsToggle" aria-haspopup="true" aria-expanded="false" aria-controls="settingsMenu">
        <svg class="icon" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
            <path d="M4 7h9M19 7h1M4 17h1M11 17h9"/>
            <circle cx="16" cy="7" r="2.5"/>
            <circle cx="8" cy="17" r="2.5"/>
        </svg>
        <span class="sidebar-label" id="settingsToggleSidebarLabel">Settings</span>
        <!-- What is set now; steps aside while the menu itself shows it -->
        <span class="settings-hints" aria-hidden="true">
            <span id="settingsLanguageHint"></span>
            <svg class="icon theme-hint-dark" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">${THEME_ICON_MOON}</svg>
            <svg class="icon theme-hint-light" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">${THEME_ICON_SUN}</svg>
        </span>
    </button>
    <button class="theme-toggle sidebar-collapse" id="sidebarCollapse" aria-label="Collapse menu">
        <svg class="icon" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="m15 18-6-6 6-6"/></svg>
        <span class="sidebar-label" id="sidebarCollapseLabel">Collapse</span>
    </button>
</div>
`;

// Preferences rather than destinations, so they sit behind one entry in the
// sidebar footer. Lives on <body>: the sidebar clips its overflow.
const SETTINGS_HTML = `
        <button class="theme-toggle sidebar-item" id="themeToggle" title="Toggle theme">
            <svg class="icon theme-icon" id="themeIcon" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M20.99 12.49a9 9 0 1 1-9.48-9.48c.4-.02.62.46.4.8a6 6 0 0 0 8.27 8.27c.35-.21.83 0 .81.41z"/></svg>
            <span class="sidebar-label" id="themeToggleSidebarLabel">Theme</span>
        </button>
        <div class="settings-row" id="settingsLanguage">
            <span id="settingsLanguageLabel">Language</span>
        </div>
`;

const MODALS_HTML = `
<div class="modal-overlay" id="appInfoModal">
    <div class="modal">
        <div class="modal-header">
            <div class="modal-title">
                <span class="header-logo" aria-hidden="true">
                    <img src="/logo.png" alt="" class="header-logo-dark">
                    <img src="/logo-light.png" alt="" class="header-logo-light">
                </span>
                <span id="appInfoModalTitle">About VARUN.SURF</span>
                <span class="modal-title-version" id="appInfoModalVersion"></span>
            </div>
            <button class="modal-close" id="appInfoModalClose">&times;</button>
        </div>
        <div class="modal-content">
            <p class="modal-intro" id="appInfoDescription">Kite spots, forecasts and live wind for kitesurfers worldwide, made to promote watersports and help you discover new places.</p>
            <div class="modal-section">
                <h3 id="appInfoVideoTitle">Promo video</h3>
                <p id="appInfoVideoText">See varun.surf in action in a <a href="https://www.youtube.com/watch?v=lb8X-2_qyp4" class="modal-link" target="_blank" rel="noopener">one-minute video</a> on YouTube.</p>
            </div>
            <div class="modal-section">
                <h3 id="appInfoContactTitle">Contact</h3>
                <p id="appInfoContactText">Questions, a bug you found, a missing kite spot, or an idea for collaboration or advertising? Email <a href="mailto:hello@varun.surf" class="modal-link">hello@varun.surf</a>.</p>
            </div>
            <div class="modal-section">
                <h3 id="appInfoDevTitle">Developers</h3>
                <p id="appInfoDevText">Use the data in AI assistants through the <a href="/mcp" class="modal-link">MCP server</a> or in a terminal with the <a href="/cli" class="modal-link">CLI</a>. The code is on <a href="https://github.com/pwittchen/varun.surf" class="modal-link" target="_blank" rel="noopener">GitHub</a>, along with the <a href="https://github.com/pwittchen/varun.surf/releases" class="modal-link" target="_blank" rel="noopener">changelog</a>.</p>
            </div>
            <div class="modal-section">
                <h3 id="appInfoPrivacyTitle">Privacy</h3>
                <p id="appInfoPrivacyText">See the <a href="/privacy" class="modal-link">privacy policy</a>.</p>
            </div>
            <div class="modal-section">
                <h3 id="appInfoAuthorTitle">Author</h3>
                <p id="appInfoAuthorText">Made in Poland 🇵🇱 by <a href="https://wittchen.io" class="modal-link" target="_blank" rel="noopener">Piotr Wittchen</a>.</p>
            </div>
        </div>
    </div>
</div>

<div class="modal-overlay" id="androidAppModal">
    <div class="modal modal-confirm">
        <div class="modal-header">
            <div class="modal-title">
                <img src="/app-icon.png" alt="" class="modal-title-logo" width="28" height="28">
                <span id="androidAppModalTitle">VARUN.SURF for Android</span>
            </div>
            <button class="modal-close" id="androidAppModalClose">&times;</button>
        </div>
        <div class="modal-content">
            <p class="modal-intro" id="androidAppModalText">The same spots, forecasts and live wind in an app made for your phone, with your favourites and a home screen widget.</p>
            <div class="modal-actions">
                <button class="modal-button modal-button-secondary" id="androidAppModalCancel">Not now</button>
                <a class="modal-button modal-button-primary" id="androidAppModalConfirm" href="${PLAY_STORE_URL}" target="_blank" rel="noopener">
                    ${PLAY_ICON_SVG}
                    <span id="androidAppModalConfirmLabel">Get it on Google Play</span>
                </a>
            </div>
        </div>
    </div>
</div>

<div class="modal-overlay" id="kiteSizeModal">
    <div class="modal">
        <div class="modal-header">
            <div class="modal-title">
                <span>Kite & Board Size Calculator</span>
            </div>
            <button class="modal-close" id="kiteSizeModalClose">&times;</button>
        </div>
        <div class="modal-content">
            <div class="calc-input-group">
                <label class="calc-label" for="windSpeed">Wind Speed (knots)</label>
                <input type="number" id="windSpeed" class="calc-input" placeholder="Enter wind speed in knots" min="5"
                       max="50" step="1">
            </div>

            <div class="calc-input-group">
                <label class="calc-label" for="riderWeight">Rider Weight (kg)</label>
                <input type="number" id="riderWeight" class="calc-input" placeholder="Enter your weight in kg" min="40"
                       max="150" step="1">
            </div>

            <div class="calc-input-group">
                <label class="calc-label" for="skillLevel">Skill Level & Conditions</label>
                <select id="skillLevel" class="calc-select">
                    <option value="">Select skill level & conditions</option>
                    <option value="beginner-flat">Beginner - Flat Water</option>
                    <option value="beginner-small">Beginner - Small Waves</option>
                    <option value="intermediate-flat">Intermediate - Flat Water</option>
                    <option value="intermediate-medium">Intermediate - Medium Waves</option>
                    <option value="advanced-flat">Advanced - Flat Water</option>
                    <option value="advanced-medium">Advanced - Medium Waves</option>
                    <option value="advanced-large">Advanced - Large Waves</option>
                </select>
            </div>

            <button class="calc-button" id="calculateBtn">Calculate</button>

            <div class="calc-warning" id="calcWarning"></div>

            <div class="calc-result" id="calcResult">
                <div class="calc-result-title">Recommended Equipment</div>
                <div class="calc-result-item">
                    <div class="calc-result-label">Kite Size</div>
                    <div class="calc-result-value" id="kiteSize">-</div>
                </div>
                <div class="calc-result-item">
                    <div class="calc-result-label">Board Size</div>
                    <div class="calc-result-value" id="boardSize">-</div>
                </div>
                <div class="modal-disclaimer">
                    ⚠️ These are general recommendations. Actual equipment choice may vary based on specific kite model,
                    board type, and personal preference. Always consult with experienced riders or instructors for your
                    local conditions.
                </div>
            </div>
        </div>
    </div>
</div>
`;

// Header of the pages built around the sidebar alone (status, sources, MCP,
// CLI, metrics): the language switch is the only control they need, and the
// wordmark moves in here at mobile widths, where the sidebar steps aside.
const MINIMAL_HEADER_HTML = `
<div class="header-content">
    <h2 class="page-title" id="pageTitle"></h2>
    <div class="header-actions">
        <!-- Filled by languageSelect.js -->
        <div class="language-select" id="languageToggle"></div>
    </div>
</div>
`;

// Insert the sidebar, before anything wires up its buttons. It goes after the
// header: both are fixed on the same layer, so the later one wins the overlap —
// and the sidebar owns the left inset the header leaves for it.
export function renderSidebar() {
    if (document.getElementById('sideMenu')) {
        return;
    }
    const aside = document.createElement('aside');
    aside.className = 'side-menu';
    aside.id = 'sideMenu';
    aside.setAttribute('aria-label', 'Menu');
    aside.innerHTML = SIDEBAR_HTML;

    const header = document.querySelector('.fixed-header');
    if (header) {
        header.after(aside);
    } else {
        document.body.insertBefore(aside, document.body.firstChild);
    }

    const settings = document.createElement('div');
    settings.className = 'settings-menu';
    settings.id = 'settingsMenu';
    settings.hidden = true;
    settings.innerHTML = SETTINGS_HTML;
    aside.after(settings);

    mountModes();
}

// The main page has a list to switch and filter, so there the view buttons form
// a segmented control in the header and the filters become chips beside it.
// They are the same buttons the other pages carry, moved rather than copied, so
// everything wired to their ids keeps working.
function mountModes() {
    const viewSwitch = document.getElementById('viewSwitch');
    const filterChips = document.getElementById('filterChips');
    if (!viewSwitch || !filterChips) {
        return;
    }
    ['gridViewBtn', 'listViewBtn', 'mapToggle', 'globeToggle']
        .forEach(id => viewSwitch.appendChild(document.getElementById(id)));
    ['favoritesToggle', 'firingSortToggle', 'liveStationsToggle']
        .forEach(id => filterChips.appendChild(document.getElementById(id)));
}

// The running version, shown greyed out next to the about modal's title. Asked
// for the first time the modal opens rather than on load: a page that never
// opens it never pays for the request, and the answer is the same all session.
let appVersion = null;

export async function loadAppVersion() {
    const el = document.getElementById('appInfoModalVersion');
    if (!el) {
        return;
    }
    if (appVersion) {
        el.textContent = appVersion;
        return;
    }
    try {
        const status = await api.fetchStatus();
        if (!status.version) {
            return;
        }
        appVersion = status.version.startsWith('v') ? status.version : `v${status.version}`;
        el.textContent = appVersion;
    } catch (error) {
        console.error('Error fetching app version:', error);
    }
}

export function renderModals() {
    if (document.getElementById('appInfoModal')) {
        return;
    }
    const holder = document.createElement('div');
    holder.innerHTML = MODALS_HTML;
    while (holder.firstElementChild) {
        document.body.appendChild(holder.firstElementChild);
    }
}

export function renderMinimalHeader() {
    if (document.querySelector('.fixed-header')) {
        return;
    }
    const header = document.createElement('div');
    header.className = 'fixed-header';
    header.innerHTML = MINIMAL_HEADER_HTML;
    document.body.insertBefore(header, document.body.firstChild);
}

// Fill in the language switch of the header. `onChange` redraws the page's copy
// once the picked language is in place.
export function setupLanguageSwitch(onChange) {
    setupLanguageSelect(document.getElementById('languageToggle'), onChange);
    updateLanguageSwitch();
}

// The parts of the language switch, and of the document, that are written in the
// language in use. The pages call it from the same place they redraw the rest of
// their copy, the first time before the switch is there.
export function updateLanguageSwitch() {
    const language = state.getLanguage();
    document.documentElement.lang = language;

    const articlesLink = document.getElementById('articlesLink');
    if (articlesLink) {
        articlesLink.href = buildArticlesUrl(language);
    }

    const hint = document.getElementById('settingsLanguageHint');
    if (hint) {
        hint.textContent = LANGUAGES.find(({code}) => code === language).flag;
    }

    const button = document.querySelector('#languageToggle .language-button');
    if (button) {
        button.title = translations.t('languageToggleTooltip');
    }
}
