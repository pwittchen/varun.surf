// ============================================================================
// ARTICLES
// The pages arrive complete from the server (ArticleRenderer), text and facts
// included; this fills in their widgets: live wind, the map and the calculator.
// ============================================================================

import * as calculator from '../common/calculator.js';
import * as date from '../common/date.js';
import * as map from '../common/map.js';
import * as routing from '../common/routing.js';
import * as state from '../common/state.js';
import * as toolsPage from '../common/toolsPage.js';
import * as translations from '../common/translations.js';
import * as weather from '../common/weather.js';
import * as windClimate from '../common/windClimate.js';

const REFRESH_MS = 60 * 1000;

// Forecast hours that count towards a day: nobody rides at night
const FIRST_DAY_HOUR = 6;
const LAST_DAY_HOUR = 21;
const FORECAST_DAYS = 5;

// How far the slider of the map reaches
const MAP_HOURS = 72;

// The spans the ranking can be sorted by, in hours ahead
const RANKING_SPANS = [
    {label: 'now', hours: 0},
    {label: 'next24h', hours: 24},
    {label: 'next3days', hours: 72}
];

const {slug, language, labels} = JSON.parse(document.getElementById('articleData').textContent);

// wgId -> live data of a spot, null until the first answer
let spots = null;

// ============================================================================
// WIND DATA
// ============================================================================

const upcoming = (spot, hours) => spot.hours.slice(0, Math.max(1, hours));

const strongest = hours => hours.reduce((best, hour) => (!best || hour.wind > best.wind ? hour : best), null);

/**
 * The wind at a spot now: the station's reading while it is fresh, the forecast otherwise.
 * @returns {{wind: number, gusts: number, direction: string, isLive: boolean}|null}
 */
function windNow(spot) {
    const live = spot.currentConditions;
    if (live && live.date && !date.isConditionsOutdated(live.date)) {
        return {...live, isLive: true};
    }
    return spot.hours.length > 0 ? {...spot.hours[0], isLive: false} : null;
}

const windWithin = (spot, hours) => (hours === 0 ? windNow(spot) : strongest(upcoming(spot, hours)));

/** The strongest daytime wind of each of the coming days. */
function windByDay(spot) {
    const days = new Map();
    spot.hours.forEach(hour => {
        const time = date.parseForecastDate(hour.time);
        if (time.getHours() < FIRST_DAY_HOUR || time.getHours() > LAST_DAY_HOUR) {
            return;
        }
        const day = time.toDateString();
        const best = days.get(day);
        if (!best || hour.wind > best.wind) {
            days.set(day, {...hour, date: time});
        }
    });
    return [...days.values()].slice(0, FORECAST_DAYS);
}

const knots = value => `${Math.round(value)} kts`;

const describeWind = wind =>
    `${knots(wind.wind)}, ${labels.gusts} ${Math.round(wind.gusts)}, ${wind.direction || ''}`;

// ============================================================================
// DOM
// ============================================================================

function element(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined) el.textContent = text;
    return el;
}

function windReadout(wind) {
    const readout = element('span', `article-wind ${weather.getWindClass(wind.wind)}`);
    const arrow = element('span', 'article-wind-arrow', weather.getWindArrow(wind.direction));
    arrow.setAttribute('aria-hidden', 'true');
    readout.append(arrow, ` ${knots(wind.wind)}`);
    readout.title = describeWind(wind);
    return readout;
}

/** The spots a widget shows that have an entry in the last answer. */
const spotsOf = widget => (spots
    ? widget.dataset.spots.split(',').map(id => spots.get(Number(id))).filter(Boolean)
    : []);

const message = () => element('p', 'article-widget-message', spots ? labels.noData : labels.loading);

// ============================================================================
// WIDGETS
// Each takes its element once and returns what redraws it when the data lands
// ============================================================================

function spotWidget(widget) {
    return () => {
        const [spot] = spotsOf(widget);
        const now = spot && windNow(spot);
        if (!now) {
            widget.replaceChildren(message());
            return;
        }

        const current = element('p', 'article-live-now');
        const source = element('span', now.isLive ? 'article-badge article-badge-live' : 'article-badge',
            now.isLive ? labels.live : labels.forecast);
        current.append(element('span', 'article-live-label', labels.now), windReadout(now),
            element('span', 'article-live-gusts', `${labels.gusts} ${Math.round(now.gusts)}`), source);

        const chart = element('div', 'article-days');
        const days = windByDay(spot);
        // A floor under the scale, so that a calm week looks calm
        const scale = Math.max(25, ...days.map(day => day.wind));
        days.forEach(day => {
            const column = element('div', 'article-day');
            column.title = describeWind(day);
            const bar = element('span', `article-day-bar ${weather.getWindClass(day.wind)}`);
            bar.style.height = `${Math.round((day.wind / scale) * 100)}%`;
            const track = element('span', 'article-day-track');
            track.append(bar);
            column.append(element('span', 'article-day-value', String(Math.round(day.wind))), track,
                element('span', 'article-day-name',
                    day.date.toLocaleDateString(translations.locale(), {weekday: 'short'})));
            chart.append(column);
        });

        widget.replaceChildren(current, element('p', 'article-live-caption', labels.maxWind), chart);
    };
}

function rankingWidget(widget) {
    let hours = 0;
    const list = element('ol', 'article-ranking');
    const switcher = element('div', 'article-switch');

    function draw() {
        const ranked = spotsOf(widget)
            .map(spot => ({spot, wind: windWithin(spot, hours)}))
            .filter(({wind}) => wind)
            .sort((a, b) => b.wind.wind - a.wind.wind);
        if (ranked.length === 0) {
            const row = element('li');
            row.append(message());
            list.replaceChildren(row);
            return;
        }
        const scale = Math.max(25, ranked[0].wind.wind);
        list.replaceChildren(...ranked.map(({spot, wind}) => {
            const row = element('li');
            const link = element('a', 'article-ranking-name', spot.name);
            link.href = routing.buildSpotUrl(spot);
            const track = element('span', 'article-ranking-track');
            const bar = element('span', `article-ranking-bar ${weather.getWindClass(wind.wind)}`);
            bar.style.width = `${Math.round((wind.wind / scale) * 100)}%`;
            track.append(bar);
            row.append(link, track, windReadout(wind));
            return row;
        }));
    }

    RANKING_SPANS.forEach(span => {
        const button = element('button', '', labels[span.label]);
        button.type = 'button';
        button.setAttribute('aria-pressed', String(span.hours === hours));
        button.addEventListener('click', () => {
            hours = span.hours;
            [...switcher.children].forEach(other => other.setAttribute('aria-pressed', String(other === button)));
            draw();
        });
        switcher.append(button);
    });

    widget.replaceChildren(element('p', 'article-widget-title', labels.windRanking), switcher, list);
    return draw;
}

let leafletRequest = null;

function loadLeaflet() {
    leafletRequest ||= new Promise((resolve, reject) => {
        const styles = element('link');
        styles.rel = 'stylesheet';
        styles.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
        const script = element('script');
        script.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
        script.onload = resolve;
        script.onerror = () => reject(new Error('Leaflet is unavailable'));
        document.head.append(styles, script);
    });
    return leafletRequest;
}

// Leaflet and its tiles are only worth their weight once the map is about to be seen
function whenNear(widget, callback) {
    new IntersectionObserver((entries, observer) => {
        if (entries.some(entry => entry.isIntersecting)) {
            observer.disconnect();
            callback();
        }
    }, {rootMargin: '400px'}).observe(widget);
}

function mapWidget(widget) {
    const canvas = element('div', 'article-map');
    const slider = element('input', 'article-slider');
    Object.assign(slider, {type: 'range', min: 0, max: MAP_HOURS, value: 0});
    slider.setAttribute('aria-label', labels.windMap);
    const time = element('output', 'article-slider-value');
    const controls = element('div', 'article-slider-row');
    controls.append(slider, time);
    widget.replaceChildren(element('p', 'article-widget-title', labels.windMap), canvas, controls);

    let leafletMap = null;
    const markers = new Map();

    const windAt = (spot, hour) => (hour === 0 ? windNow(spot) : spot.hours[hour]);

    function popup(spot, wind) {
        const content = element('div', 'article-popup');
        const link = element('a', '', spot.name);
        link.href = routing.buildSpotUrl(spot);
        content.append(link, wind ? windReadout(wind) : element('span', '', labels.noData));
        return content;
    }

    function draw() {
        const shown = spotsOf(widget).filter(spot => spot.coordinates);
        const hour = Number(slider.value);
        const grid = shown.find(spot => spot.hours[hour]);
        time.textContent = hour === 0 || !grid
            ? labels.now
            : date.parseForecastDate(grid.hours[hour].time).toLocaleString(translations.locale(),
                {weekday: 'short', hour: '2-digit', minute: '2-digit'});
        if (!leafletMap || shown.length === 0) {
            return;
        }
        const before = markers.size;
        shown.forEach(spot => {
            const wind = windAt(spot, hour);
            const icon = map.createMarkerIcon(wind ? weather.getMapWindClass(wind.wind) : 'wind-no-data');
            let marker = markers.get(spot.wgId);
            if (marker) {
                marker.setIcon(icon).setPopupContent(popup(spot, wind));
            } else {
                marker = L.marker([spot.coordinates.lat, spot.coordinates.lon], {icon, title: spot.name})
                    .bindPopup(popup(spot, wind))
                    .addTo(leafletMap);
                markers.set(spot.wgId, marker);
            }
        });
        // Coordinates land one by one after a restart, so the view follows new markers. Not
        // animated: a fit started during another one's animation is lost
        if (markers.size > before) {
            leafletMap.fitBounds(L.featureGroup([...markers.values()]).getBounds(),
                {padding: [30, 30], maxZoom: 11, animate: false});
        }
    }

    slider.addEventListener('input', draw);

    whenNear(widget, () => {
        loadLeaflet().then(() => {
            // The wheel scrolls the article rather than zooming a map in the middle of it
            leafletMap = L.map(canvas, {center: [47, 10], zoom: 4, scrollWheelZoom: false});
            map.createTileLayer('osm').addTo(leafletMap);
            draw();
        }).catch(error => {
            console.error(error);
            widget.remove();
        });
    });

    return draw;
}

/** The terrain, the water and the wind of a spot, as on its own page. Desktop only, as there. */
function spot3dWidget(widget) {
    if (!window.matchMedia('(min-width: 1005px)').matches) {
        widget.remove();
        return null;
    }
    const title = element('p', 'article-widget-title', translations.t('view3dTabLabel'));
    const canvas = element('div', 'spot-3d-view article-3d');
    widget.replaceChildren(title, canvas);

    let spot3d = null;
    let view = null;

    const conditions = spot => {
        const wind = windNow(spot);
        return wind && {...wind, isCurrent: wind.isLive};
    };

    function draw() {
        const [spot] = spotsOf(widget);
        if (!spot3d || !spot?.coordinates) {
            return;
        }
        title.textContent = `${translations.t('view3dTabLabel')}: ${spot.name}`;
        if (view) {
            view.update(spot);
        } else {
            view = spot3d.create(canvas, spot, {getConditions: conditions, zoomAfterClick: true});
        }
    }

    whenNear(widget, async () => {
        try {
            const scene = await import('../common/spot3d.js');
            if (!scene.isSupported()) {
                widget.remove();
                return;
            }
            spot3d = scene;
            draw();
        } catch (error) {
            console.error(error);
            widget.remove();
        }
    });

    return draw;
}

const OFF_SEASON = 0;
const GOOD_SEASON = 1;
const PEAK_SEASON = 2;
const SEASON_CLASSES = ['season-off', 'season-good', 'season-peak'];

function seasonLegend() {
    const legend = element('div', 'article-season-legend');
    [[PEAK_SEASON, labels.peakSeason], [GOOD_SEASON, labels.goodSeason], [OFF_SEASON, labels.offSeason]]
        .forEach(([level, label]) => {
            const entry = element('span');
            entry.append(element('i', `season-dot ${SEASON_CLASSES[level]}`), ` ${label}`);
            legend.append(entry);
        });
    const scale = element('span', 'article-season-scale');
    scale.append(`${labels.averageWind}: `, ...[3, 8, 12, 18, 25].map(wind => {
        const step = element('b', '', wind === 3 ? '<5' : `${wind}${wind === 25 ? '+' : ''}`);
        step.style.background = `rgb(${map.windFieldColor(wind).join(',')})`;
        return step;
    }), ' kts');
    legend.append(scale);
    return legend;
}

/** The world month by month: the average wind, and which spots are in season. */
function seasonMapWidget(widget) {
    const seasons = JSON.parse(widget.dataset.seasons)
        .map(spot => ({...spot, levels: [...spot.months].map(Number)}));
    const monthName = (month, style) => {
        const name = new Date(2027, month, 1).toLocaleDateString(translations.locale(), {month: style});
        // Lithuanian has numbers for short names
        return /^\d/.test(name) ? monthName(month, 'long').slice(0, 4) : name;
    };

    const canvas = element('div', 'article-map article-season-map');
    const slider = element('input', 'article-slider');
    Object.assign(slider, {type: 'range', min: 0, max: 11, value: new Date().getMonth()});
    slider.setAttribute('aria-label', labels.month);
    const name = element('output', 'article-slider-value');
    // A label under each stop of the slider, to click the month itself. Only for the pointer:
    // the slider already says and does the same for a keyboard and a screen reader
    const months = element('div', 'article-season-months');
    months.setAttribute('aria-hidden', 'true');
    months.append(...Array.from({length: 12}, (_, month) => {
        const button = element('button', '', monthName(month, 'short').replace('.', ''));
        button.type = 'button';
        button.tabIndex = -1;
        button.addEventListener('click', () => pick(month));
        return button;
    }));
    const track = element('div', 'article-season-track');
    track.append(slider, months);
    const controls = element('div', 'article-slider-row article-season-controls');
    controls.append(track, name);
    const inSeason = element('p', 'article-season-spots');
    widget.replaceChildren(element('p', 'article-widget-title', labels.seasonMap), canvas, controls,
        seasonLegend(), inSeason);

    let layer = null;
    let markers = [];

    function popup(spot) {
        const content = element('div', 'article-popup');
        const link = element('a', '', spot.name);
        link.href = routing.buildSpotUrl(spot);
        content.append(link, element('span', '', spot.country));
        [[PEAK_SEASON, labels.peakSeason], [GOOD_SEASON, labels.goodSeason]].forEach(([level, label]) => {
            const months = spot.levels.flatMap((other, month) => (other === level ? monthName(month, 'short') : []));
            if (months.length > 0) {
                content.append(element('span', '', `${label}: ${months.join(', ')}`));
            }
        });
        return content;
    }

    function draw() {
        const month = Number(slider.value);
        name.textContent = monthName(month, 'long');
        slider.setAttribute('aria-valuetext', name.textContent);
        [...months.children].forEach((button, index) => button.classList.toggle('active', index === month));

        const best = seasons.filter(spot => spot.levels[month] === PEAK_SEASON);
        inSeason.replaceChildren(element('strong', '', `${labels.peakSeason}: `));
        best.forEach((spot, index) => {
            const link = element('a', '', spot.name);
            link.href = routing.buildSpotUrl(spot);
            link.title = spot.country;
            inSeason.append(index > 0 ? ' · ' : '', link);
        });

        layer?.setMonth(month);
        markers.forEach(({spot, marker}) => {
            const level = spot.levels[month];
            marker.getElement().firstElementChild.className = `season-dot ${SEASON_CLASSES[level]}`;
            marker.setZIndexOffset(level * 1000);
        });
    }

    function pick(month) {
        slider.value = month;
        draw();
    }

    slider.addEventListener('input', () => pick(slider.value));
    draw();

    whenNear(widget, async () => {
        try {
            // The grid is a file of its own, fetched only by this widget
            const [{default: climate}] = await Promise.all([import('../data/windClimate.json'), loadLeaflet()]);
            const world = L.map(canvas, {
                center: [14, 5],
                // The width of the world, or as much of it as keeps the spots apart on a phone
                zoom: Math.max(1, Math.log2(canvas.clientWidth / 256)),
                minZoom: 1,
                maxZoom: 8,
                zoomSnap: 0,
                maxBounds: [[-72, -180], [82, 180]],
                maxBoundsViscosity: 1,
                scrollWheelZoom: false
            });
            map.createTileLayer('osm').addTo(world);
            world.attributionControl.addAttribution(
                '<a href="https://psl.noaa.gov/data/gridded/data.ncep.reanalysis.html">NOAA PSL</a> 1991–2020');
            layer = windClimate.createWindClimateLayer(climate, Number(slider.value)).addTo(world);
            markers = seasons.map(spot => ({
                spot,
                marker: L.marker([spot.lat, spot.lon], {
                    title: spot.name,
                    icon: L.divIcon({className: 'season-marker', html: '<i></i>', iconSize: [22, 22]})
                }).bindPopup(() => popup(spot)).addTo(world)
            }));
            draw();
            new IntersectionObserver(([entry]) => layer.setRunning(entry.isIntersecting)).observe(canvas);
        } catch (error) {
            // The calendar below says the same
            console.error(error);
            widget.remove();
        }
    });
    return null;
}

function calculatorWidget(widget) {
    const t = translations.t;
    const saved = state.getCalculatorInputs() || {};

    function slider(label, min, max, value, unit) {
        const row = element('label', 'article-calculator-row');
        const input = element('input', 'article-slider');
        Object.assign(input, {type: 'range', min, max, value});
        const output = element('output', 'article-slider-value');
        const show = () => { output.textContent = `${input.value} ${unit}`; };
        input.addEventListener('input', show);
        show();
        row.append(element('span', '', label), output, input);
        return {row, input};
    }

    const wind = slider(t('windSpeedLabel'), 8, 40, Number(saved.windSpeed) || 18, 'kts');
    const weight = slider(t('riderWeightLabel'), 40, 120, Number(saved.riderWeight) || 75, 'kg');

    const level = element('select', 'calc-select');
    [
        ['beginner-flat', 'skillBeginnerFlat'],
        ['beginner-small', 'skillBeginnerSmall'],
        ['intermediate-flat', 'skillIntermediateFlat'],
        ['intermediate-medium', 'skillIntermediateMedium'],
        ['advanced-flat', 'skillAdvancedFlat'],
        ['advanced-medium', 'skillAdvancedMedium'],
        ['advanced-large', 'skillAdvancedLarge']
    ].forEach(([value, label]) => level.add(new Option(t(label), value)));
    level.value = saved.skillLevel || 'intermediate-flat';
    const levelRow = element('label', 'article-calculator-row');
    levelRow.append(element('span', '', t('skillLevelLabel')), level);

    const result = element('div', 'article-calculator-result');
    result.setAttribute('aria-live', 'polite');

    function calculate() {
        const windSpeed = Number(wind.input.value);
        const riderWeight = Number(weight.input.value);
        const warning = calculator.validateInput(windSpeed, riderWeight, level.value);
        if (warning) {
            // The warnings are the calculator's own copy and carry markup
            const note = element('p');
            note.innerHTML = t(warning);
            result.replaceChildren(note);
            return;
        }
        const kite = element('p');
        kite.append(`${t('kiteSizeLabel')} `, element('strong', '',
            `${calculator.calculateKiteSize(windSpeed, riderWeight, level.value)} m²`));
        const board = element('p');
        board.append(`${t('boardSizeLabel')} `, element('strong', '',
            calculator.calculateBoardSize(riderWeight, level.value)));
        result.replaceChildren(kite, board);
    }

    [wind.input, weight.input, level].forEach(input => input.addEventListener('input', calculate));
    widget.replaceChildren(element('p', 'article-widget-title', labels.calculator),
        wind.row, weight.row, levelRow, result);
    calculate();
    return null;
}

// The player, and the cookies it brings, load only when asked for
function videoWidget(widget) {
    const link = widget.querySelector('a');
    const id = encodeURIComponent(widget.dataset.video);
    widget.style.backgroundImage = `url("https://i.ytimg.com/vi/${id}/hqdefault.jpg")`;
    link.addEventListener('click', e => {
        e.preventDefault();
        const player = element('iframe');
        player.src = `https://www.youtube-nocookie.com/embed/${id}?autoplay=1`;
        player.title = link.textContent;
        player.allow = 'autoplay; encrypted-media; picture-in-picture';
        player.allowFullscreen = true;
        widget.replaceChildren(player);
    });
    return null;
}

const WIDGETS = {
    'spot': spotWidget,
    'spots-wind': rankingWidget,
    'spots-map': mapWidget,
    'spot-3d': spot3dWidget,
    'season-map': seasonMapWidget,
    'calculator': calculatorWidget,
    'video': videoWidget
};

// ============================================================================
// HEADER
// ============================================================================

const icon = path => `<svg class="icon" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`;

const CHEVRON_ICON = icon('m9 6 6 6-6 6');
const WIDEN_ICON = icon('M3 12h18M7 8l-4 4 4 4M17 8l4 4-4 4');
const NARROW_ICON = icon('M2 12h7M22 12h-7M6 8l4 4-4 4M18 8l-4 4 4 4');

// Before the rest is set up, so that a stored choice does not move the text later
document.body.classList.toggle('article-wide', state.getArticleWide());

/** "Articles > the article", the first part leading back to the list. */
function setupTitle(title) {
    const list = element('a', 'page-title-parent', labels.articles);
    list.href = routing.buildArticlesUrl(language);
    const arrow = element('span', 'page-title-arrow');
    arrow.innerHTML = CHEVRON_ICON;
    const current = element('span', 'page-title-current', title);
    current.title = title;
    const pageTitle = document.getElementById('pageTitle');
    pageTitle.classList.add('page-title-path');
    pageTitle.replaceChildren(list, arrow, current);
}

function setupWidthToggle() {
    const toggle = element('button', 'theme-toggle article-width-toggle');
    toggle.type = 'button';

    function show() {
        const wide = state.getArticleWide();
        const label = wide ? labels.narrowText : labels.widenText;
        document.body.classList.toggle('article-wide', wide);
        toggle.innerHTML = wide ? NARROW_ICON : WIDEN_ICON;
        toggle.title = label;
        toggle.setAttribute('aria-label', label);
    }

    toggle.addEventListener('click', () => {
        // The text above changes its height with the width, so what is being read is put back in its place
        const top = document.querySelector('.fixed-header').offsetHeight;
        const anchor = [...document.querySelectorAll('.article > *')]
            .find(block => block.getBoundingClientRect().bottom > top);
        const before = anchor?.getBoundingClientRect().top;
        state.setArticleWide(!state.getArticleWide());
        show();
        // Leaflet measures its maps again only when the window changes
        window.dispatchEvent(new Event('resize'));
        if (anchor && window.scrollY > 0) {
            window.scrollBy({top: anchor.getBoundingClientRect().top - before, behavior: 'instant'});
        }
    });
    show();
    document.querySelector('.header-actions').append(toggle);
}

// ============================================================================
// INITIALIZATION
// ============================================================================

async function refresh(redraws) {
    try {
        const response = await fetch(`/api/v1/articles/${slug}/spots`, {credentials: 'same-origin'});
        if (!response.ok) {
            throw new Error(`HTTP Error: ${response.status}`);
        }
        spots = new Map((await response.json()).map(spot => [spot.wgId, spot]));
    } catch (error) {
        console.error('Error fetching the spots of the article:', error);
        // Whatever was drawn before stays; the first failure says there is no data
        spots ||= new Map();
    }
    redraws.forEach(redraw => redraw());
}

document.addEventListener('DOMContentLoaded', async () => {
    // The address decides the language of the page, so a shared link opens in the one it was
    // written in; picking another leads to the address of that one
    state.setPageLanguage(language);
    await toolsPage.setup({
        onLanguagePick: picked => {
            window.location.href = routing.buildArticlesUrl(picked, slug);
        }
    });
    const title = document.querySelector('.article h1')?.textContent;
    if (title) {
        setupTitle(title);
        setupWidthToggle();
    } else {
        document.getElementById('pageTitle').textContent = labels.articles;
    }
    document.getElementById('articlesLink').setAttribute('aria-current', 'page');

    const redraws = [...document.querySelectorAll('[data-widget]')]
        .map(widget => WIDGETS[widget.dataset.widget](widget))
        .filter(Boolean);
    if (redraws.length === 0) {
        return;
    }
    redraws.forEach(redraw => redraw());
    await refresh(redraws);
    setInterval(() => {
        if (!document.hidden) {
            void refresh(redraws);
        }
    }, REFRESH_MS);
});
