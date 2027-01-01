// ============================================================================
// COMMAND PALETTE
// Ctrl/Cmd+K on every page with the sidebar: jump to a spot or a country, switch
// the view or the theme, open the calculator. Its commands are the buttons the
// page already carries, pressed for the user - so a command does exactly what
// its button does there, and one a page does not offer is not listed.
// Also home to the "G then ..." shortcuts, which press the same buttons.
// ============================================================================

import * as flags from './flags.js';
import { LANGUAGES } from './languages.js';
import * as routing from './routing.js';
import * as spotSearch from './spotSearch.js';
import * as state from './state.js';
import * as translations from './translations.js';
import { normalizeForSearch, spotMatchesQuery } from './search.js';

const MAX_SPOTS = 8;
const MAX_COUNTRIES = 5;

// How long the second key of a "G then ..." shortcut is waited for
const CHORD_MS = 1000;

const COMMANDS = [
    {button: 'spotsLink', label: 'sidebarSpots', chord: 's'},
    {button: 'gridViewBtn', label: 'gridViewTooltip', chord: 'g'},
    {button: 'listViewBtn', label: 'listViewTooltip', chord: 'l'},
    {button: 'mapToggle', label: 'mapToggleTooltip', chord: 'm'},
    {button: 'globeToggle', label: 'globeToggleTooltip', chord: 'o'},
    {button: 'favoritesToggle', label: 'favoritesToggleTooltip'},
    {button: 'firingSortToggle', label: 'firingSortTooltip'},
    {button: 'liveStationsToggle', label: 'liveStationsTooltip'},
    {button: 'kiteSizeToggle', label: 'kiteSizeToggleTooltip'},
    {button: 'randomSpotToggle', label: 'randomSpotTooltip'},
    {button: 'articlesLink', label: 'sidebarArticles', chord: 'a'},
    {button: 'themeToggle', label: 'themeToggleTooltip'},
    {button: 'statusLink', label: 'sidebarStatus'},
    {button: 'sourcesLink', label: 'sidebarSources'},
    {button: 'mcpLink', label: 'mcpLinkTooltip'},
    {button: 'cliLink', label: 'cliLinkTooltip'},
    {button: 'infoToggle', label: 'infoToggleTooltip'}
];

let dialog = null;
let input = null;
let list = null;
let items = [];
let activeIndex = 0;
let options = {};

function countryName(country) {
    return translations.t(country.replace(/\s+/g, '')) || country;
}

function pressable(id) {
    const btn = document.getElementById(id);
    const usable = btn
        && !btn.disabled
        && !btn.classList.contains('disabled-in-map')
        && !btn.classList.contains('side-menu-disabled');
    return usable ? btn : null;
}

function commandItems(query) {
    return COMMANDS
        .filter(command => pressable(command.button))
        .map(command => ({
            label: translations.t(command.label),
            keys: command.chord ? ['G', command.chord.toUpperCase()] : [],
            run: () => pressable(command.button)?.click()
        }))
        .filter(item => query === '' || normalizeForSearch(item.label).includes(query));
}

// One command per language, once something is typed: nine more rows would bury
// the rest of the untouched list
function languageItems(query) {
    if (query === '' || !document.getElementById('languageToggle')) {
        return [];
    }
    return LANGUAGES
        .filter(({code}) => code !== state.getLanguage())
        .map(({code, name, flag}) => ({
            icon: flag,
            label: `${translations.t('settingsLanguage')}: ${name}`,
            keys: [],
            run: () => document.querySelector(`#languageToggle [data-value="${code}"]`).click()
        }))
        .filter(item => normalizeForSearch(item.label).includes(query));
}

function spotItem(spot) {
    return {
        icon: flags.getCountryFlag(spot.country),
        label: spot.name,
        detail: countryName(spot.country),
        run: () => routing.navigateToSpot(spot)
    };
}

function spotItems(spots, query) {
    if (query === '') {
        const favorites = state.getFavorites();
        return spots.filter(spot => favorites.includes(spot.name)).slice(0, MAX_SPOTS).map(spotItem);
    }

    // A name that starts with what was typed beats one that merely contains it
    const startsWithQuery = spot => normalizeForSearch(spot.name).startsWith(query);
    const matches = spots.filter(spot => spotMatchesQuery(spot, query));
    return [
        ...matches.filter(startsWithQuery),
        ...matches.filter(spot => !startsWithQuery(spot))
    ].slice(0, MAX_SPOTS).map(spotItem);
}

function countryItems(spots, query) {
    if (query === '') {
        return [];
    }
    return [...new Set(spots.map(spot => spot.country).filter(Boolean))]
        .filter(country => normalizeForSearch(countryName(country)).includes(query)
            || normalizeForSearch(country).includes(query))
        .slice(0, MAX_COUNTRIES)
        .map(country => ({
            icon: flags.getCountryFlag(country),
            label: countryName(country),
            run: () => (options.onCountry || routing.navigateToCountry)(country)
        }));
}

function element(tag, className, text) {
    const el = document.createElement(tag);
    el.className = className;
    if (text) {
        el.textContent = text;
    }
    return el;
}

function setActive(index) {
    activeIndex = index;
    list.querySelectorAll('.palette-item').forEach((row, i) => {
        const isActive = i === index;
        row.setAttribute('aria-selected', String(isActive));
        if (isActive) {
            input.setAttribute('aria-activedescendant', row.id);
            row.scrollIntoView({block: 'nearest'});
        }
    });
}

function renderGroups(groups) {
    items = [];
    list.replaceChildren();
    input.removeAttribute('aria-activedescendant');

    groups.filter(group => group.items.length > 0).forEach(group => {
        list.appendChild(element('div', 'palette-group', translations.t(group.title)));
        group.items.forEach(item => {
            const index = items.push(item) - 1;
            const row = element('div', 'palette-item');
            row.id = `paletteItem${index}`;
            row.setAttribute('role', 'option');
            row.appendChild(element('span', 'palette-item-icon', item.icon));
            row.appendChild(element('span', 'palette-item-label', item.label));
            if (item.detail) {
                row.appendChild(element('span', 'palette-item-detail', item.detail));
            }
            (item.keys || []).forEach(key => row.appendChild(element('kbd', 'palette-key', key)));
            row.addEventListener('pointermove', () => {
                if (activeIndex !== index) {
                    setActive(index);
                }
            });
            row.addEventListener('click', () => run(item));
            list.appendChild(row);
        });
    });

    if (items.length === 0) {
        list.appendChild(element('div', 'palette-empty', translations.t('searchNoResults')));
        return;
    }
    setActive(0);
}

async function render() {
    const query = normalizeForSearch(input.value.trim());
    const commands = {title: 'paletteCommands', items: [...commandItems(query), ...languageItems(query)]};
    const held = options.getSpots ? options.getSpots() : [];
    const paint = spots => {
        const found = [
            {title: query === '' ? 'sidebarFavorites' : 'sidebarSpots', items: spotItems(spots, query)},
            {title: 'paletteCountries', items: countryItems(spots, query)}
        ];
        renderGroups(query === '' ? [commands, ...found] : [...found, commands]);
    };

    paint(held);

    // Pages without the list fetch it on first use; only the query still in the
    // field gets to repaint once it lands
    if (held.length === 0) {
        const spots = await spotSearch.loadSpots();
        if (dialog.open && normalizeForSearch(input.value.trim()) === query) {
            paint(spots);
        }
    }
}

function run(item) {
    dialog.close();
    item.run();
}

function open() {
    if (dialog.open || document.querySelector('.modal-overlay.active')) {
        return;
    }
    input.value = '';
    input.placeholder = translations.t('palettePlaceholder');
    input.setAttribute('aria-label', translations.t('palettePlaceholder'));
    dialog.showModal();
    render();
}

function build() {
    dialog = element('dialog', 'palette');
    dialog.id = 'commandPalette';

    input = element('input', 'palette-input');
    input.type = 'text';
    input.id = 'commandPaletteInput';
    input.autocomplete = 'off';
    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-expanded', 'true');
    input.setAttribute('aria-controls', 'commandPaletteList');
    input.setAttribute('aria-autocomplete', 'list');

    list = element('div', 'palette-list');
    list.id = 'commandPaletteList';
    list.setAttribute('role', 'listbox');

    dialog.append(input, list);
    document.body.appendChild(dialog);

    input.addEventListener('input', render);
    input.addEventListener('keydown', e => {
        if (items.length === 0 || e.isComposing) {
            return;
        }
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            const step = e.key === 'ArrowDown' ? 1 : -1;
            setActive((activeIndex + step + items.length) % items.length);
        } else if (e.key === 'Enter') {
            e.preventDefault();
            run(items[activeIndex]);
        }
    });

    // The dialog has no padding, so a click on the element itself is a click on
    // the backdrop
    dialog.addEventListener('click', e => {
        if (e.target === dialog) {
            dialog.close();
        }
    });
}

/**
 * Whether a bare letter may act as a shortcut right now: not while typing, not
 * with a modifier held, and not under an open dialog.
 */
export function acceptsShortcut(e) {
    if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) {
        return false;
    }
    const target = e.target;
    if (target instanceof HTMLElement
        && (target.isContentEditable || target.matches('input, textarea, select'))) {
        return false;
    }
    return !document.querySelector('.modal-overlay.active, dialog[open]');
}

function setupChords() {
    let armedAt = 0;

    document.addEventListener('keydown', e => {
        if (!acceptsShortcut(e)) {
            return;
        }
        const key = e.key.toLowerCase();
        const armed = Date.now() - armedAt < CHORD_MS;
        armedAt = 0;

        if (armed) {
            const command = COMMANDS.find(candidate => candidate.chord === key);
            const btn = command && pressable(command.button);
            if (btn) {
                e.preventDefault();
                btn.click();
            }
        } else if (key === 'g') {
            armedAt = Date.now();
        }
    });
}

/**
 * @param {object} [config]
 * @param {function} [config.getSpots] - Spots the page already holds; fetched when it holds none
 * @param {function} [config.onCountry] - Filters by a country in place instead of navigating to it
 */
export function setup(config = {}) {
    options = config;
    build();
    setupChords();

    const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
    const key = document.getElementById('commandPaletteKey');
    if (key) {
        key.textContent = isMac ? '⌘K' : 'Ctrl K';
    }

    document.getElementById('commandPaletteToggle')?.addEventListener('click', open);

    document.addEventListener('keydown', e => {
        if (e.key.toLowerCase() !== 'k' || !(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) {
            return;
        }
        e.preventDefault();
        if (dialog.open) {
            dialog.close();
        } else {
            open();
        }
    });
}
