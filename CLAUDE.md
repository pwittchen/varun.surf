# CLAUDE.md - AI Agent Context

## Project Overview

**varun.surf** is a weather forecast and real-time wind conditions dashboard designed specifically for kitesurfers. The application aggregates forecast data and live wind conditions for multiple kite spots worldwide, presenting them in a unified, easy-to-browse interface.

**Live URL**: https://varun.surf

## Tech Stack

- **Backend**: Spring Boot 3.5.16 (Reactive WebFlux)
- **Java**: Version 25 with preview features enabled
- **Build Tool**: Gradle
- **Frontend Build**: Bun (replaces npm for faster builds)
- **Dependencies**:
  - Spring WebFlux (reactive, non-blocking)
  - Spring Security (session cookie gating and security headers)
  - Spring AI 1.0.2 (OpenAI integration for forecast analysis)
  - Spring AI MCP server (WebFlux SSE transport)
  - Spring Actuator with Micrometer/Prometheus metrics
  - Spring AOP (retries via @Retryable)
  - OkHttp 4.12.0 (HTTP client)
  - Gson 2.14.0 (JSON serialization)
  - JavaTuples 1.2
  - Guava 33.7.1-jre (EvictingQueue for metrics and health history)
  - spring-dotenv 4.0.0 (environment variable loading)
- **Containerization**: Docker with GHCR deployment
- **Frontend**: Vanilla JavaScript (static/index.html)
- **Testing**: JUnit 5, Truth 1.4.5, MockWebServer, Playwright 1.62.0 (E2E), Jacoco 0.8.13 (coverage)

## Architecture Overview

### High-Level Flow

```
Browser Frontend (static/index.html)
    ↓ (HTTP REST)
Spring Boot Backend API (/api/v1/*)
    ├─→ /api/v1/spots (all spots with forecasts)
    ├─→ /api/v1/spots/{id} (single spot, triggers IFS fetch)
    ├─→ /api/v1/spots/{id}/{model} (single spot with GFS or IFS forecast)
    ├─→ GET /api/v1/spots/{id}/info?language=<code> (the spot's description in one language)
    ├─→ POST /api/v1/spots/{id}/analysis (on-demand AI analysis, cached 24h)
    ├─→ POST /api/v1/spots/{id}/icm (fetch the ICM forecast by name, for the Android app)
    ├─→ /api/v1/wind (hourly wind for all spots on one shared grid, for the maps)
    ├─→ /api/v1/forecast/{wgId} (one spot's full hourly forecast: wind, temp, rain, cloud, pressure, waves)
    ├─→ /api/v1/sponsors (sponsors and main sponsors)
    ├─→ /api/v1/status (system status, uptime, counts)
    ├─→ /api/v1/status/history (health check history, uptime %, latency)
    ├─→ /api/v1/status/sources (forecast, live station and spots data sources)
    ├─→ /api/v1/status/forecast (how far the running forecast sweep got)
    ├─→ /api/v1/metrics (application metrics)
    ├─→ /api/v1/health (health check)
    ├─→ /api/v1/session (hands out the SESSION cookie the rest of the API needs)
    ├─→ /api/v1/articles/{slug}/spots (live data of the spots an article shows)
    └─→ /llms/*.md (LLM-friendly Markdown for spots, countries, wind and articles)
    ↓
AggregatorService (core orchestrator with Java 25 StructuredTaskScope)
    ├─→ ForecastService → Windguru micro API (GFS & IFS models)
    ├─→ CurrentConditionsService → Multiple station providers (14 strategies)
    ├─→ GoogleMapsService → Google Maps (URL resolver, coordinates)
    ├─→ AiServiceEn/AiServicePl → LLM (OpenAI, language-specific)
    ├─→ MetricsHistoryService → Prometheus metrics with history
    └─→ HealthHistoryService → Health check history (90 data points)
```

### Key Components

1. **AggregatorService** (`service/AggregatorService.java`)
   - Central orchestrator with scheduled tasks:
     - Forecasts: every 3 hours (GFS model, daily + hourly). Every 15 minutes the spots
       that still have no forecast are fetched again (the whole sweep when most of them
       have none), and nothing is fetched when none is missing, so what a sweep missed
       after a restart does not stay empty until the next tick
     - Current conditions: every 1 minute
     - Expired on-demand data eviction: every 1 hour
   - Nothing calls an LLM on a timer. The AI analysis is the only paid operation,
     and it is generated only when a visitor presses a button - see On-Demand
     Generation below
   - Uses Java 25 StructuredTaskScope with virtual threads for concurrent execution
   - Semaphore-based rate limiting (4 forecasts, 32 conditions, 4 model discovery).
     The Windguru limits are low on purpose: at 32 wide Windguru blocked the
     production IP for "unusual traffic". `ForecastService` also pauses every
     Windguru request for 30 minutes after a 403/429 (sweep, retry pass and model
     discovery are skipped while paused) and shares one wave fetch across models.
     A refused request is failed for good - never retried, not even in the sweep's
     retry pass - and counted as failed on the metrics page: as a failed HTTP client
     request (`exception="HTTP 403"`/`"HTTP 429"`) and, when it hit the sweep, as a
     failed forecast fetch
   - Maintains multiple in-memory caches (ConcurrentHashMap):
     - forecastCache: Map<Integer, ForecastData(daily, Map<ForecastModel, List<Forecast>>)>
     - currentConditions: Map<Integer, CurrentConditions>
     - currentConditionsHistory: Map<Integer, EvictingQueue<CurrentConditions>> (12h history)
     - aiAnalyses: Map<AnalysisLanguage, Map<Integer, GeneratedAnalysis(text, createdAtMs)>>
       (one cache per language, 24h TTL)
     - hourlyForecastCacheTimestamps: Map<Integer, Long> (3h TTL)
     - locationCoordinates: Map<Integer, Coordinates>
     - spotPhotos: Map<Integer, String>
     - spots: ConcurrentMap<Integer, Spot>
   - On-demand IFS model fetching when single spot is accessed
   - The ICM model (Polish and Czech spots) is fetched with the other models when a
     spot is opened, from the meteo.pl meteogram API - see ForecastService below

2. **ForecastService** (`service/forecast/ForecastService.java`)
   - Fetches weather forecasts from Windguru micro API
   - Supports 40+ forecast models dynamically (GFS, IFS, ICON, NAM, HRRR, AROME, etc.)
   - All available Windguru models defined in `ForecastModel` enum with `modelKey` and `displayName`
   - Parses text-based exports using regex patterns
   - Returns ForecastData with daily and per-model hourly forecasts
   - Data includes: wind speed/gust, direction (deg + cardinal), temperature, precipitation
   - `IcmForecastService` (`service/forecast/IcmForecastService.java`) supplies the one
     non-Windguru model, ICM UM 4 km, for Polish and Czech spots. It reads the JSON
     behind the app.meteo.pl meteogram: `GET devmgramapi.meteo.pl/meteorograms/available`
     for the latest run, then `POST /meteorograms/um4_120` (falling back to `um4_60`)
     with the spot's coordinates - 120 hourly rows of wind, gusts, direction, temperature,
     rain, cloud and pressure, in Warsaw time. Free, no LLM: ICM retired the old
     meteogram images that used to be read by a vision model. It also builds the spot's
     `icmUrl` (`https://app.meteo.pl/meteogram/{lat},{lon}`)

3. **CurrentConditionsService** (`service/live/CurrentConditionsService.java`)
   - Uses strategy pattern for different weather station providers
   - 14 strategy implementations for weather stations:
     - WiatrKadynyStations (Poland - multiple locations)
     - Podersdorf (Austria - Neusiedler See)
     - PodersdorfScpodo (Austria - Podersdorf, scpodo.at fallback)
     - Puck (Poland)
     - Turawa (Poland)
     - TurawaWunderground (Poland - Turawa South, Weather Underground PWS dashboard page)
     - MB (Poland - Mrzeżyno)
     - TarifaArteVida (Spain - Tarifa)
     - Mietkow (Poland)
     - Svencele (Lithuania)
     - ElMedano (Spain - Tenerife)
     - LeBarcares (France - winds-up.com)
     - Prasonisi (Greece - Rhodes)
     - Silvaplana (Switzerland - kitesailing.ch)
   - Scrapes/parses real-time wind data from station websites
   - Filters empty conditions (not cached)
   - Returns current wind speed, gusts, direction, temperature, timestamp

4. **AiService** (`service/ai/AiService.java`, `AiServiceEn.java`, `AiServicePl.java`)
   - Optional feature (disabled by default via feature flag)
   - Writes in every website language (`AnalysisLanguage`, kept in sync with
     `common/languages.js` by a test): English and Polish have prompts of their own,
     the others use the English one plus an instruction to answer in that language
     (`AiServiceEn.fetchAiAnalysisIn`)
   - Generates AI-powered forecast summaries using Spring AI ChatClient
   - Uses OpenAI (gpt-6-luna) as the LLM provider
   - Professional kitesurfing analyst prompt with kite size recommendations:
     - Below 8 kts: not rideable
     - 8-11 kts: foil only
     - 12-14 kts: large kite (12-17 m²)
     - 15-18 kts: medium kite (11-12 m²)
     - 19-25 kts: small kite (9-10 m²)
     - 28+ kts: very small kite (5-7 m²)
   - Streams responses with 15s timeout and 3 retries
   - Supports an optional spot-specific prompt fragment via `SpotInfo.llmComment`
     in `spot-info/en.json` and `pl.json`, injected into the prompt as ADDITIONAL SPOT-SPECIFIC CONTEXT.
     Each service reads the comment from the `SpotInfo` in its own language
     (`spotInfo` for EN, `spotInfoPL` for PL) and falls back to the English one
     when the translation carries none. Use it for local effects the gridded
     forecast misses - venturi acceleration, thermal winds, direction-only spots
   - The only forecast data in the prompt is the spot's `HourlyForecast` (the
     same data `/api/v1/forecast/{wgId}` serves): wind, gusts, direction, temperature,
     rain, cloud, pressure and waves. Daily averages were dropped: they hide the
     hours a session actually happens in
   - Rows are hourly for the first `AiService.DETAILED_HOURS` (48) hours, then
     every `COARSE_STRIDE` (3) hours - which is the resolution Windguru itself
     drops to after ~3 days, so the skipped rows would only repeat held-forward
     values
   - Night rows are dropped: only hours between `FIRST_DAY_HOUR` (6) and
     `LAST_DAY_HOUR` (21) reach the prompt, and the prompt tells the model to
     analyse only the hours present, so it never names a 03:00 window. ~48 rows
     over 5 days (a third fewer than with nights). The window is generous on
     purpose - the same constants serve a Baltic summer evening and a Canarian
     winter morning
   - The three wave columns are dropped for spots with no wave data (inland
     lakes), so the header never promises a column the rows don't carry
   - A spot with no hourly forecast gets no analysis at all (rather than one
     written from its name), since nothing else in the prompt carries a forecast

5. **GoogleMapsService** (`service/map/GoogleMapsService.java`)
   - Converts location URLs to Coordinates objects
   - Unshortens goo.gl and maps.app.goo.gl URLs (max 5 redirects)
   - Extracts coordinates from @lat,lng format
   - Coordinates cached in locationCoordinates map
   - Lazy-loaded on first spot access

6. **SpotsController** (`controller/SpotsController.java`)
   - REST API endpoints:
     - `GET /api/v1/spots` - all spots with cached data
     - `GET /api/v1/spots/{id}` - single spot (GFS, triggers async IFS fetch)
     - `GET /api/v1/spots/{id}/{model}` - single spot with model selection (gfs/ifs)
     - `GET /api/v1/wind?hours=N` - hourly wind for every spot on one shared time grid
     - `GET /api/v1/forecast/{wgId}` - one spot's full hourly forecast on the same grid (404 when unknown)
     - `POST /api/v1/spots/{id}/analysis?language=<code>` - writes the
       spot's AI analysis in that one language and answers with the spot carrying it (400
       unsupported language, 404 unknown spot, 503 when it could not be written)
     - `POST /api/v1/spots/{id}/analysis?lang=en|pl` - the call of the Android app up to 1.1.2, same path:
       writes English and Polish together (503 when either could not be written)
     - `GET /api/v1/spots/{id}/info?language=<code>` - the spot's `SpotInfo` in one language, English
       when it has none (400 unsupported language, 404 unknown spot). `SpotInfoTranslations` reads them
       from `spot-info/<code>.json`; the spot itself carries only English and Polish
     - `POST /api/v1/spots/{id}/icm` - fetches the spot's ICM forecast unless it is already
       cached, and answers with the spot carrying ICM among its `availableModels`
       (404 unknown spot, 503 when ICM does not cover the spot or nothing was fetched).
       Opening a spot fetches ICM anyway; this is kept for the Android app's button
   - Returns reactive types: `Flux<Spot>` and `Mono<Spot>`
   - Enriches spots with cached forecasts, conditions, AI analysis
   - Uses SpotsControllerMetrics for request tracking
   - `/api/v1/spots` strips `forecastHourly` (too large for ~940 spots), so the
     map's forecast timeline reads `/api/v1/wind` instead: `HourlyForecastMapper`
     projects every spot's hourly GFS forecast onto one shared grid and emits
     wind/gusts/direction as parallel arrays (roughly 100 KB gzipped for 120
     hours across the current spot list, and it grows with it)
   - `hours` says how far the grid should reach (default 120, capped at 16 days):
     a desktop map asks for the whole forecast run, a phone for the five days its
     slider has room for, and neither pays for the other's payload. The grid ends
     where the forecast stops covering most spots, so an over-long request is
     answered with what there is rather than a tail of empty hours

7. **StatusController** (`controller/StatusController.java`)
   - REST API endpoints:
     - `GET /api/v1/health` - simple health check
     - `GET /api/v1/status` - detailed status (version, uptime, spots/countries/live stations count)
     - `GET /api/v1/status/history` - health check history with uptime % and average latency
     - `GET /api/v1/status/sources` - forecast, live station and spots data sources (forecast sources pinged live)
     - `GET /api/v1/status/forecast` - progress of the forecast sweep (spots done, fetched, empty, failed, cached)
   - Returns application status and statistics

8. **MetricsController** (`controller/MetricsController.java`)
   - REST API endpoints:
     - `GET /api/v1/metrics` - application metrics
     - `GET /api/v1/metrics/history` - metrics history over time (60 points, sampled every 5s)
   - Exposes gauges, counters, timers, JVM metrics, HTTP client metrics

9. **SessionAuthenticationFilter** (`config/SessionAuthenticationFilter.java`)
    - `WebFilter` registered in Spring Security filter chain (before authentication)
    - Gates API access behind the `SESSION` cookie:
      - **Exempt paths** (no cookie required): `/api/v1/health`, `/actuator/**`, `/llms/**`, `/mcp/**`, static assets
      - **API paths** (`/api/v1/**`): requires a valid token, returns 401 without
      - **Page visits** (all other paths): issued a cookie, and reissued one once the
        token is past its half-life so an active visitor is never cut off mid-visit
      - **`/api/v1/session`**: the one path under `/api/v1/` treated as a page visit
        rather than gated, so a client with no page to load can still get a cookie
        (`SessionController`, 204). A caller already holding a fresh token gets no
        `Set-Cookie` and keeps the one it has
    - Cookie: httpOnly, sameSite=Lax, path=/, and Secure only when `X-Forwarded-Proto`
      says the visitor is on https (a Secure cookie over plain http is dropped, which
      would break local runs and the e2e suite)

10. **SessionTokenService** (`config/SessionTokenService.java`)
    - Mints and verifies the cookie value: `<expiry epoch second>.<base64url HMAC-SHA256>`
    - Stateless by design, which fixes two things the in-memory `WebSession` had:
      the store capped at 10 000 sessions and then failed every further page visit
      (a trivial DoS), and a restart or blue-green swap logged every visitor out
    - Secret from `app.session.secret` (`APP_SESSION_SECRET`). Left empty a random
      one is generated at startup and a warning is logged: it works, but cookies do
      not survive a restart and are not shared between blue and green
    - Lifetime from `app.session.max-age-seconds` (default: 86400)
    - Because nothing is stored server-side, `SecurityConfig` also pins
      `NoOpServerSecurityContextRepository` and `NoOpServerRequestCache` - both
      defaults reach for a `WebSession` on every request, read our token as an
      unknown session id and answer with a cookie-clearing `Set-Cookie`

11. **SponsorsController** (`controller/SponsorsController.java`)
   - REST API endpoints:
     - `GET /api/v1/sponsors` - main sponsors only (isMain=true)
   - Loads from sponsors.json at startup

12. **LlmController** (`controller/LlmController.java`)
   - Serves LLM-friendly Markdown (`text/markdown`) under `/llms`:
     - `GET /llms/spots.md` - all spots with live conditions and forecast summary
     - `GET /llms/spots/{id}.md` - single spot with full hourly forecast
     - `GET /llms/spots/{id}/wind.md` - one spot's wind hour by hour (`hours`, `minWind`)
     - `GET /llms/wind.md` - every spot reaching a wind speed in the hours ahead
       (`minWind`, `hours`, `country`, `limit`)
     - `GET /llms/countries.md` - country index
     - `GET /llms/countries/{slug}.md` - spots in one country
   - The two wind documents and the `get_wind_forecast` / `find_windy_spots` MCP tools
     share one renderer: the static `renderWindForecast` / `renderWindySpots` methods
     here, over the same grid `/api/v1/forecast/{wgId}` and `/api/v1/wind` serve
   - Rendered from the AggregatorService caches, no session cookie required

13. **SeoController** (`controller/SeoController.java`)
   - Server-rendered entry points for crawlers and link previews:
     - `GET /spot/{slug}` - single spot page with meta tags, e.g. `/spot/jastarnia`
     - `GET /spot/{slug}/tv` - its TV view, with the spot page as the canonical address
     - `GET /spot/{id}[/tv]` - the address from before the slugs, 301 to the slug with the
       query kept; so is a slug typed with capitals or diacritics. An unknown spot is a 404
     - `GET /country/{countryName}` - country page with meta tags
     - `GET /sitemap.xml` - sitemap covering all spots and countries
   - `SpotSlugs` gives every spot its slug when the list is loaded: the name in lowercase
     ASCII, the country added when another spot already has it (then the id too). Renaming a
     spot changes its address, and only the id keeps redirecting to the new one
   - The page is told its spot's id in `<meta name="spot-id">`, which `getSpotIdFromUrl`
     (`routing.js`) reads, since the API is asked by id

    - `ArticlesController` serves the articles: `GET /articles` (the list) and `GET /article/{slug}` in English and
      `/{language}/articles`, `/{language}/article/{slug}` in the others, rendered by `ArticleRenderer` into the
      `articles.html` template, `/llms/articles.md`, `/llms/articles/{slug}.md?language=<code>`, and
      `GET /api/v1/articles/{slug}/spots` (live data of an article's spots, caches only).
      The MCP tools `list_articles` and `get_article` (`ArticleMcpTools`) return the same Markdown

14. **McpToolService** (`service/mcp/McpToolService.java`, `config/McpConfig.java`)
   - Exposes the spot data as MCP tools: `list_spots`, `get_spot`, `get_wind_forecast`,
     `find_spot_by_name`, `find_windy_spots`, `list_countries`, `get_spots_by_country`,
     `get_status`
   - `get_wind_forecast` and `find_windy_spots` serve the same grid-aligned wind
     `/api/v1/forecast/{wgId}` and `/api/v1/wind` do, rendered as Markdown: one spot
     hour by hour, and every spot at once filtered by wind speed. The hourly table
     in `get_spot` is capped at 24 entries and answers "what is this spot like";
     these two answer "when will it blow" and "where should I go"
   - Registered as a `ToolCallbackProvider` in `McpConfig`; see the MCP section of README.md

### Data Model

**Spot** (`model/spot/Spot.java`)
```java
{
  id: int,
  wgId: int,                    // Windguru ID
  name: String,
  country: String,
  slug: String,                 // unique, the spot's address: /spot/{slug}
  windguruUrl: String,
  windguruFallbackUrl: String,  // optional fallback for forecasts
  forecast: List<Forecast>,
  forecastHourly: List<Forecast>,
  currentConditions: CurrentConditions,
  currentConditionsHistory: List<CurrentConditions>,
  aiAnalyses: Map<String, AiAnalysis(text, createdAt)>, // by language code
  aiAnalysisEn: String,            // for the Android app up to 1.1.2: both languages or neither
  aiAnalysisPl: String,
  aiAnalysisEnCreatedAt: String,   // ISO-8601 instant, when the analysis was written
  aiAnalysisPlCreatedAt: String,
  spotPhotoUrl: String,
  coordinates: Coordinates,
  spotInfo: SpotInfo,
  spotInfoPL: SpotInfo,
  sponsors: List<Sponsor>,
  availableModels: List<AvailableModel>,  // dynamically discovered forecast models
  lastUpdated: String
}
```

**Forecast** (`model/forecast/Forecast.java`)
```java
{
  time: String,                 // hourly timestamp
  windSpeed: double,            // in knots
  gust: double,                 // in knots
  directionDeg: int,            // 0-360
  directionCardinal: String,    // N, NE, E, etc.
  tempC: double,
  precipMm: double
}
```

**CurrentConditions** (`model/live/CurrentConditions.java`)
```java
{
  windSpeed: double,
  gust: double,
  directionDeg: int,
  directionCardinal: String,
  tempC: double,
  updatedAt: String
}
```

## Data Sources

### spots.json
- Location: `src/main/resources/spots.json`
- Contains ~940 kite spots across 59 countries (Poland, Germany, Denmark, Netherlands, France, Spain, Portugal, Italy, Greece, Turkey, the Balkans, the Baltics, Scandinavia, the UK, Brazil, Egypt, South Africa, the USA, Australia and a selection of the best-known spots in Asia and the Americas)
- Each spot includes: location, URLs (Windguru, Windfinder, ICM, webcam); the descriptions are in `spot-info/<code>.json`
- Loaded on startup by `JsonSpotsDataProvider`

### spot-info/<code>.json
- Location: `src/main/resources/spot-info/`, one file per website language
- The spots' descriptions (`SpotInfo`), keyed by `wgId` (for a spot with no `windguruUrl` that is the
  id `Spot.wgId()` derives from its name and country, so renaming such a spot moves its key)
- `en.json` and `pl.json` also hold the optional `llmComment`
- Loaded on startup by `SpotInfoTranslations`; `JsonSpotsDataProvider` puts the English and Polish ones
  into each `Spot` as `spotInfo` / `spotInfoPL`, so the API carries them. A changed English text needs all of them changed too

### articles/
- Location: `src/main/resources/articles/` - `index.json`, `<language>/<slug>.json` and `labels/<language>.json`,
  loaded on startup by `ArticlesDataProvider`. Pictures come from `src/frontend/images/`
- How to add one and every block type: `docs/ARTICLES.md`. Every article is required in all 18 languages
  (`ArticlesDataProviderTest`)

### External APIs
- **micro.windguru.cz**: Text-based forecast exports (parsed with regex)
- **Weather stations** (14 integrations):
  - wiatrkadyny.pl (Poland - Kadyny, Puck, Mrzeżyno, etc.)
  - kiteriders.at and scpodo.at (Austria - Podersdorf)
  - Turawa station and Weather Underground PWS dashboard (Poland - Turawa)
  - Mietków station (Poland)
  - Svencele station (Lithuania)
  - Tarifa Arte Vida (Spain)
  - El Medano (Tenerife, Spain)
  - winds-up.com (France - Le Barcarès)
  - prasonisi.com (Greece - Rhodes)
  - kitesailing.ch (Switzerland - Silvaplana)

## Configuration

### application.yml
Key feature flags:
```yaml
app:
  feature:
    ai:
      forecast:
        analysis:
          enabled: false        # AI analysis disabled by default
  session:
    max-age-seconds: 86400      # SESSION cookie max age (24 hours)
    secret: ${APP_SESSION_SECRET:}        # signs the SESSION cookie; random if unset
  proxy:                                  # Oxylabs residential proxy, off by default
    oxylabs:
      host: pr.oxylabs.io
      port: 7777
      username: ${OXYLABS_USERNAME:}
      password: ${OXYLABS_PASSWORD:}
      country: ${OXYLABS_COUNTRY:}        # optional exit country, e.g. PL
    windguru:
      enabled: ${OXYLABS_WINDGURU_ENABLED:false}       # micro.windguru.cz forecasts and model discovery
    live-stations:
      enabled: ${OXYLABS_LIVE_STATIONS_ENABLED:false}  # the 14 live station strategies
    other:
      enabled: ${OXYLABS_OTHER_ENABLED:false}          # Google Maps, ICM meteo.pl, source pings

spring:
  ai:
    openai:
      api-key: YOUR_API_KEY
      chat:
        options:
          model: gpt-6-luna
          temperature: 1.0      # reasoning models accept only 1, Spring AI defaults to 0.7
          reasoning-effort: low
    mcp:
      server:
        enabled: true           # MCP server (SSE at /mcp/sse, messages at /mcp/message)
        name: varun-surf
        type: ASYNC

management:
  endpoints:
    web:
      exposure:
        include: health,metrics,prometheus
  prometheus:
    metrics:
      export:
        enabled: true
```

## Build & Run

```bash
# Build
./gradlew build

# Run
./gradlew bootRun

# Test
./gradlew test

# E2E tests (headless)
./gradlew testE2e

# E2E tests (visible browser)
./gradlew testE2eNoHeadless

# Docker
docker build -t varun-surf .
docker run -p 8080:8080 varun-surf
```

## Development Practices

### Conventions
- Java 25 with preview features enabled
- Reactive programming with WebFlux (avoid blocking operations)
- In-memory caching (no database)
- Scheduled data fetching (every 3 hours for forecasts, every 1 minute for current conditions)
- Strategy pattern for extensible weather station providers
- Commit messages must NOT include "Co-Authored-By" or any AI attribution lines

### Testing
- Unit tests use JUnit 5 + Truth assertions
- MockWebServer for HTTP mocking
- E2E tests use Playwright with Chromium browser
- Test coverage for services, controllers, mappers, and strategies
- Test coverage should be at least 80%

### E2E Testing
- **Framework**: Playwright with Chromium browser
- **Location**: `src/e2e/java/com/github/pwittchen/varun/e2e/`
- **Base Class**: `BaseE2eTest` - starts Spring Boot app, manages Playwright lifecycle
- **Test Classes**:
  - `MainPageE2eTest` - main page functionality (spots grid, filters, modals, theme)
  - `SingleSpotE2eTest` - single spot view (forecast tabs, model dropdown, navigation)
  - `StatusPageE2eTest` - status page (system status, API endpoints, refresh)
- **Commands**:
  - `./gradlew testE2e` - run headless (CI mode)
  - `./gradlew testE2eNoHeadless` - run with visible browser (debugging)
- **Configuration**: Tests start embedded Spring Boot server on port 8080

### Code Organization
```
src/main/java/com/github/pwittchen/varun/
├── Application.java
├── config/                    # Configuration classes
│   ├── GsonConfig.java
│   ├── LLMConfig.java
│   ├── NettyConfig.java
│   ├── AsyncConfig.java
│   ├── MetricsConfig.java
│   ├── OkHttpClientConfig.java # OkHttp clients (default, Windguru, live stations)
│   ├── OxylabsProxy.java      # optional Oxylabs residential proxy, per target
│   ├── CorsConfig.java
│   ├── WebConfig.java
│   ├── SecurityConfig.java    # Spring Security (session filter, no login)
│   ├── SessionTokenService.java # signed stateless SESSION cookie token
│   ├── SessionAuthenticationFilter.java # Session-based API access gating
│   ├── CacheControlFilter.java # Cache-Control headers (cache busting)
│   ├── McpConfig.java         # MCP tool callback provider
│   └── LoggingFilter.java
├── controller/                # REST controllers
│   ├── SpotsController.java
│   ├── SponsorsController.java
│   ├── StatusController.java
│   ├── MetricsController.java
│   ├── LlmController.java     # /llms/*.md Markdown for LLMs
│   └── SeoController.java     # /spot/{slug}, /country/{name}, /sitemap.xml
├── data/                      # Data providers
│   ├── spots/JsonSpotsDataProvider.java
│   ├── spots/SpotSlugs.java   # readable, unique spot addresses
│   ├── spots/SpotInfoTranslations.java # spot descriptions in every language
│   └── sponsors/JsonSponsorsDataProvider.java
├── exception/                 # Custom exceptions
├── mapper/                    # Data transformation
│   ├── WeatherForecastMapper.java
│   └── HourlyForecastMapper.java # hourly forecasts onto one shared time grid
├── metrics/                   # Micrometer metrics
│   ├── AggregatorServiceMetrics.java
│   ├── SpotsControllerMetrics.java
│   └── HttpClientMetricsEventListener.java
├── model/                     # Domain models (records)
│   ├── forecast/              # Forecast, ForecastData, ForecastModel (40+ models), AvailableModel,
│   │                          # HourlyForecast, WindTimeline, ForecastWg
│   ├── spot/                  # Spot, SpotInfo
│   ├── sponsor/               # Sponsor
│   ├── live/                  # CurrentConditions, filter/
│   ├── map/                   # Coordinates
│   └── status/                # Uptime, SourceHealthResult
└── service/                   # Business logic
    ├── AggregatorService.java
    ├── ai/                    # AiService, AiServiceEn, AiServicePl
    ├── forecast/              # ForecastService, IcmForecastService,
    │                          # ForecastAverageCalculator
    ├── live/                  # CurrentConditionsService, FetchCurrentConditionsStrategyBase
    │   └── strategy/          # 14 weather station strategies
    ├── map/                   # GoogleMapsService
    ├── mcp/                   # McpToolService (MCP tools over the spot data)
    ├── seo/                   # SeoService (server-rendered pages, sitemap)
    ├── sponsors/              # SponsorsService
    ├── metrics/               # MetricsHistoryService
    └── health/                # HealthHistoryService, HealthCheckResult
```

## Deployment

- **CI/CD**: GitHub Actions
  - `ci.yml`: builds the project and runs tests with Gradle
  - `cd.yml`: runs CI, pushes the Docker image to GHCR, deploys to production, creates a GitHub release
  - `cli.yml`: fmt, clippy, tests and cargo-deny of the Rust CLI in `cli/`; on a `cli-v*` tag, the
    platform archives, a GitHub Release (not marked latest) and a check that the install script installs it
  - `deps.yml`: scheduled dependency updates - backend and frontend in one job, then the Android app (Gradle wrapper and `android/gradle/libs.versions.toml`) in its own, verified with the ANDROID lint/test/release build before it pushes
  - A pushed commit whose message contains `#no-deploy` builds nothing: `ci.yml`, `android.yml` and `cli.yml` skip their jobs (only the last commit of a push is checked; tags, pull requests and manual runs are unaffected)
- **Registry**: ghcr.io/pwittchen/varun.surf
- **VPS**: a [mikr.us](https://mikr.us) server; deployed with the `deployment.sh`
  helper script
- **Maintenance mode**: `./maintenance.sh on|off|status [dev|prod]`. `on` creates the
  `nginx/maintenance/maintenance.on` flag (gitignored), which makes nginx answer every
  request with a 503 and the static `nginx/maintenance/maintenance.html`, then stops
  the app containers, so nothing is fetched. `deployment.sh` skips while the flag is
  up (unless `ALLOW_DURING_MAINTENANCE` is set), so a CD release cannot restart the
  app. `off` runs `deployment.sh` and removes the flag only once the app is healthy
- **mikrus MCP**: when the `mikrus` MCP server is connected to Claude, server
  operations can be performed through its tools instead of SSH - `info`, `servers`,
  `stats`, `status`, `ports`, `logs`, `db`, `cloud`, `list_profiles` and `ctx` are
  read-only, while `restart`, `exec`, `domain`, `amfetamina` and `ctx_switch` change
  the server and must be confirmed with the user first. The tools act on the default
  server from the mikrus config (`~/.mikrus` or `MIKRUS_SRV`/`MIKRUS_KEY`), so check
  with `ctx` which server is selected before running anything

## Features

- [x] Single-page view of all kite spots with forecasts and live conditions
- [x] Live wind data refreshed every minute (requires page refresh)
- [x] Live conditions history (12h rolling window)
- [x] Forecasts updated every 3 hours
- [x] Spot details: description, links (Windguru, Windfinder, ICM), location, webcam
- [x] Country-based filtering
- [x] Search functionality, focused from anywhere with the "/" key (the field
      carries a "/" hint on the desktop layout). It suggests matching spots
      while filtering the list, and a pick opens the spot's page; on the map view
      it only suggests, and a pick flies the map to the spot, opening its popup and (desktop) its side peek
- [x] Header search on the single spot page (desktop only): with no list on the
      page to filter it drops a list of matching spots and jumps to the one
      picked, keyboard included; the spots list is fetched once on first focus
- [x] Favorites system
- [x] Custom spot ordering with drag-and-drop
- [x] Dark/light theme
- [x] 2-column / 3-column view toggle
- [x] Mobile-friendly UI
- [x] Kite and board size calculator
- [x] AI forecast analysis (optional, disabled by default, in every website language),
      generated on demand from a button under the spot map, written in both
      languages on one press, and valid for 24 hours
- [x] ICM UM 4 km forecast (Poland, Czech Republic) in the model dropdown, read
      from the meteo.pl meteogram API when a spot is opened; the ICM link opens
      the spot's meteogram on app.meteo.pl
- [x] The AI analysis button sits behind a confirmation modal, since each click
      spends a model call. On the mobile layout, where the card is not rendered,
      the same button sits under the forecast model dropdown in the header
- [x] Optional Oxylabs residential proxy for outgoing requests, switched on separately
      for Windguru, the live stations and everything else (never for OpenAI), with the
      state of each shown on the /metrics page
- [x] Prometheus metrics export (/actuator/prometheus)
- [x] Custom metrics dashboard (/api/v1/metrics)
- [x] Status page with uptime and stats, linking to the metrics page and the GitHub repository
- [x] Sources page (/sources) with spots, forecast and live station data sources
- [x] MCP page (/mcp, "MCP" in the sidebar) with the MCP endpoint, install command, JSON config
      and llms.txt; /tools redirects to it
- [x] CLI page (/cli, "CLI" in the sidebar) with the CLI install command and examples
- [x] Articles (/articles, "Articles" in the sidebar) in every language, each at its own address, rendered on the
      server with live wind, maps and the calculator built in; stored as JSON, see docs/ARTICLES.md
- [x] Privacy policy page (/privacy) covering the website and the Android app,
      linked from the info modal, the app's About screen and the Play listing
- [x] Short link /android redirecting to the app's Google Play listing (`WebConfig`)
- [x] Health check history (90 data points, 1-minute intervals)
- [x] Session cookie authentication (API access gated behind SESSION cookie)
- [x] Dynamic multi-model forecast support (40+ Windguru models)
- [x] Automatic language detection from browser settings, English when the browser's
      language is not supported
- [x] Translations in 18 languages (EN, PL, DE, ES, PT, PT-BR, IT, FR, DA, SV, NL, CS, NO, EL, HR, ET, LT, LV; the list is
      `common/languages.js`, dictionaries other than EN/PL are lazy-loaded files in
      `common/translations/`; spot descriptions are in
      `src/main/resources/spot-info/<code>.json`) across every page, the status, sources, MCP, CLI and
      metrics pages included (markup copy via `data-i18n`, rendered copy via
      the `toolsPage.setup({onLanguageChange})` callback)
- [x] Stale live conditions indicators (yellow for outdated data)
- [x] Fallback weather station mechanism
- [x] Interactive wind map with marker clustering, a wind field overlay
      (heatmap + animated particles) behind an on/off toggle, a matching spot
      visibility toggle (hiding the markers leaves the field alone on the map)
      and an hourly forecast timeline (the whole forecast run on a desktop,
      five days on a phone)
- [x] Globe view (/globe, desktop only): the map's spots and wind field
      (colour wash + animated particles) on a rotating planet, with the same
      filters, popups, clusters, side peek and forecast timeline as the map;
      drag to turn, wheel to zoom, idle spin that can be switched off. Field
      reach, particle speed/lifetime/density and the cluster radius are the
      map's own constants, read at an "equivalent" Leaflet zoom, so both views
      move and merge alike. d3-geo and the world-atlas outlines (1:110m, 1:50m
      once zoomed in) are loaded from unpkg on first use (`common/globe.js`)
- [x] 3D view tab on the spot page (desktop only, WebGL 2): real terrain (AWS
      Terrain Tiles) draped with Esri satellite imagery, an animated water surface
      (waves, sun glint, whitecaps above ~15 kts) and wind streaks following the
      spot's live or forecast wind. Under it sits the wind map's hourly forecast
      slider (the same `/api/v1/wind` grid), so the scene can show any forecast
      hour. Both sliders share one step: switching between the tabs keeps the
      hour. three.js is loaded from unpkg on first use (`common/spot3d.js`),
      and the scene survives the once-a-minute card rebuild
- [x] Wind map popups carrying wind, gusts and direction for the hour the
      forecast slider stands on, rewritten in place as it steps
- [x] Spot side peek on the main map (desktop only): a panel over the right edge
      of the map with the spot's links, live readout, daily forecast and
      description, opened from a button added to the popup next to everything it
      already carried, closed with its own button or Escape, and left for the
      spot page through the button in its footer
- [x] Running version shown next to the about modal title (fetched from
      /api/v1/status the first time the modal opens)
- [x] Sidebar navigation shared by every page, with a mobile drawer
- [x] Command palette (Ctrl/Cmd+K) on every page with the sidebar: spots, countries
      and commands (`common/commandPalette.js`), plus "G then S/G/L/M/O/A" for the views
      and J/K, Enter and F to walk, open and star spots on the main page
- [x] View switch and filter chips in the main page header (desktop); theme and
      language in a settings menu at the bottom of the sidebar
- [x] Embeddable spot widget (/embed) with conditions, forecast or map view (satellite/light, wind field, 5-day forecast slider) and language selection
- [x] TV view (/tv) for a full-screen spot display
- [x] SEO pages rendered server-side (/spot/{slug}, /country/{name}) and /sitemap.xml
- [x] Readable spot addresses (/spot/jastarnia), with the id ones (/spot/500760) redirecting to them
- [x] MCP server exposing the spot data as tools (/mcp/sse)
- [x] Command-line client `varun` (Rust, `cli/`) with the MCP tools' answers in a terminal,
      installed with `curl -fsSL https://varun.surf/cli/install.sh | sh`

## On-Demand Generation (AI Analysis)

The AI analysis is the only operation that costs money per call, and it does not
run on a timer. It used to sweep the whole spot list - a daily AI pass in two
languages over ~780 spots - which spent almost the entire budget on spots nobody
opened that day. (The ICM forecast used to be the second one: a vision model read
the meteo.pl meteogram image. ICM retired those images, and `IcmForecastService`
now reads the numbers from the meteogram API for free, with the other models.)

It is now triggered by a button on the single spot page - under the map on the
desktop layout, under the forecast model dropdown in the header on the mobile one,
which renders no map - generated once per language, and held for 24 hours:

- `AggregatorService.generateAiAnalysis(wgId, language)` is the only path that
  reaches a model
- One press, on the website or in the Android app, writes one language, the one it is set to. After a
  language switch the page looks as if there were no analysis and offers the button
  again, unless that language is already cached
- The call of the Android app up to 1.1.2 (`lang=`) goes through `generateAiAnalysisInEnglishAndPolish`,
  which writes both at once: that app shows whichever of the two it finds and
  offers no button for the other. For the same reason the spot carries `aiAnalysisEn` /
  `aiAnalysisPl` only when both are valid, so an analysis the website wrote in one of
  them never takes the button away there
- Both calls share one path because nginx rate-limits the paid endpoint by it
- `hasValidAiAnalysis` gates it: a result still inside its
  day is served from the cache without a call, so a reload or a second visitor is
  free
- Concurrent callers for the same spot share one generation (`aiAnalysisInFlight`
  holds a `.cache()`d Mono), so a windy Saturday does not buy
  the same paragraph several times over
- `evictExpiredOnDemandData()` runs hourly and drops what has outlived its day.
  Validity is also checked on read, so an expired result stops being served
  immediately rather than at the next sweep
- The analysis is dated: each entry of `aiAnalyses` carries `createdAt` (an ISO-8601
  instant), and the frontend prints it under the paragraph in the reader's own time
  zone. An analysis is held for a day while the forecast under it is refreshed every
  3 hours, so its age is part of reading it

Cost, per generation on gpt-6-luna: an analysis prompt is ~2200 input tokens (EN)
or ~2500 (PL) plus ~120 output. A press buys one (two in the Android app up to 1.1.2), and each language is bought at most once per spot per day. The bill is
therefore proportional to how many spots people actually open, not to the size of
the spot list.

Note: the hourly block is ~48 daylight rows carrying every forecast variable.
Lower `AiService.DETAILED_HOURS`, raise `COARSE_STRIDE`, or narrow the
`FIRST_DAY_HOUR`/`LAST_DAY_HOUR` window to trade precision for tokens.

## Important Notes for AI Assistants

1. **Reactive Code**: This project uses Spring WebFlux. Avoid blocking operations. Use `Mono`, `Flux`, and reactive operators. Exception: `.block()` is allowed within Java 25 StructuredTaskScope contexts.

2. **Java 25 StructuredTaskScope**: This project uses preview features for structured concurrency:
   - Virtual threads via `Thread.ofVirtual().factory()`
   - Scoped concurrent execution with automatic cleanup
   - Subtasks tracked within scopes (ShutdownOnFailure or default)
   - Semaphore-based rate limiting to control concurrent API calls

3. **No Database**: All data is cached in-memory using ConcurrentHashMap. State is not persisted between restarts. This is intentional for simplicity and performance.

4. **Dynamic Multi-Model Forecast Support**:
   - GFS (default): Fetched every 3h for all spots
   - 40+ models supported (GFS, IFS, ICON, NAM, HRRR, AROME, etc.) - defined in `ForecastModel` enum
   - On-demand: When single spot is accessed, all Windguru models are discovered concurrently
   - `ForecastData` uses `Map<ForecastModel, List<Forecast>>` for per-model hourly data
   - `AvailableModel` record exposes discovered models to the frontend (key + displayName)
   - `Spot.availableModels` populated dynamically based on non-empty model data
   - Frontend model selector dropdown populated from `availableModels` field

5. **Caching Strategy**:
   - Forecasts: 3-hour refresh cycle (scheduled)
   - Current conditions: 1-minute refresh cycle (scheduled)
   - AI analysis: generated on demand, 24-hour TTL, evicted hourly
   - ICM forecast: fetched with the other models when a spot is opened, same 3-hour TTL
   - Embedded maps: Lazy-loaded once, cached forever
   - Forecast models: On-demand discovery when single spot accessed, 3-hour TTL per spot

6. **Immutable Data**: All models use Java records (immutable). To update, create new instances using `.withX()` methods or record constructors.

7. **External Dependencies**: Code relies on third-party APIs (Windguru, weather stations, Google Maps, LLMs). Network failures are expected and handled gracefully with timeouts, retries, and empty fallbacks.

8. **Scheduling**: Data fetching is automated via `@Scheduled` annotations with `@Async` execution. Multiple scheduled tasks run in parallel. Frontend shows cached data. Nothing scheduled calls an LLM.

9. **Cardinal Direction Mapping**: `WeatherForecastMapper` converts degrees (0-360) to cardinal directions (N, NE, E, SE, S, SW, W, NW) with ±22.5° tolerance.

10. **AI Analysis**:
    - Disabled by default via feature flag
    - Generated on demand only, never on a schedule - see On-Demand Generation above
    - Prompts: `AiServicePl` for Polish, `AiServiceEn` for English and, with an added
      instruction, for every other website language
    - Streams content with Spring AI ChatClient
    - Supports optional per-spot context via `SpotInfo.llmComment`, taken from the
      `SpotInfo` matching the analysis language (`spotInfo` / `spotInfoPL`)
    - Professional kitesurfing analyst with kite size recommendations
    - 15s timeout between stream chunks, 3 retries. There is deliberately no delay
      between chunks: a visitor is waiting on the result, and one added second per
      chunk would outlast the proxy before the paragraph arrived

11. **Error Handling**: Uses `@Retryable` with exponential backoff, `@Recover` fallback methods, and reactive error operators (`onErrorResume`, `onErrorReturn`).

12. **Generated Frontend Assets**: Do not edit `.html`, `.css`, or `.js` files inside `src/main/resources/static`; they are minified outputs generated during the build process. Source files are in `src/frontend/`.

13. **Metrics & Monitoring**:
    - Prometheus metrics export at `/actuator/prometheus`
    - Custom metrics endpoint at `/api/v1/metrics` (no password, session cookie only)
    - Metrics history with rolling window via `MetricsHistoryService`
    - Custom metrics classes: `AggregatorServiceMetrics`, `SpotsControllerMetrics`, `HttpClientMetricsEventListener`
    - On-demand generation is counted apart from the scheduled fetches, under
      "On-demand Data Fetching" on the metrics page: `varun.ondemand.ai.*`
      (total/success/failure plus a duration timer) counts generations, so its
      total is the LLM call count the bill is made of, while
      `varun.api.analysis.requests` counts the button presses - the gap between the
      two is what the 24h cache saved

14. **Logs**:
    - Console only (`logback-spring.xml`), read with `docker logs` on the server
    - There is no logs page or endpoint: the web app cannot show them, so nothing
      needs a password and Spring Security has no login (`httpBasic`/`formLogin`
      disabled, `ReactiveUserDetailsServiceAutoConfiguration` excluded in `Application`)

15. **Health History**:
    - `HealthHistoryService` tracks health check results
    - 90 data points (rolling window)
    - 1-minute check intervals
    - Provides uptime percentage and average latency

16. **Session Cookie Authentication**:
    - All `/api/v1/**` endpoints (except `/api/v1/health` and `/api/v1/session`)
      require a valid `SESSION` cookie
    - Visitors who load the frontend get one automatically on any page visit
    - Clients with no page to load (native apps, scripts) ask `GET /api/v1/session`,
      which answers 204 and sets the same cookie
    - Requests without a valid token receive HTTP 401 with an empty body
    - Exempt paths: `/api/v1/health`, `/actuator/**`, `/llms/**`, `/mcp/**`, static assets
    - The cookie is a stateless signed token, not a session id - see `SessionTokenService`
    - Runs as a `WebFilter` before Spring Security authentication
    - This is a speed bump, not a wall: two requests get anyone a cookie, and
      `/llms/**` and `/mcp/**` serve the same data without one. What actually limits
      abuse is the rate limiting in `nginx/nginx.conf`

17. **Cache Busting** (updates visible without waiting for the Cloudflare cache):
    - CSS, JS and the logo are content-hashed at build time into `/assets/<name>.<hash>.<ext>` (`build.ts`)
    - Spot photos get a `?v=<content hash>` suffix (`AggregatorService.loadSpotPhotoPath`)
    - `CacheControlFilter` (`WebFilter`, highest precedence) sets headers on every response:
      - `/assets/**` and any `?v=`-versioned URL: `public, max-age=31536000, immutable`
      - unversioned images and root static files: `public, max-age=300, must-revalidate`
      - HTML: `no-cache, must-revalidate` (a fresh document is what makes new asset URLs reachable)
      - `/api/**`, `/actuator/**`, `/mcp/**`, `/llms/**`: `no-store`
      - a `Cache-Control` header already set by a handler is never overwritten
    - `deployment.sh` purges the Cloudflare cache after a successful deploy when
      `CLOUDFLARE_ZONE_ID` and `CLOUDFLARE_API_TOKEN` are set (skipped otherwise)

18. **Outgoing Proxy (Oxylabs)** (`config/OxylabsProxy.java`, `config/OkHttpClientConfig.java`):
    - Optional Oxylabs residential proxy (`pr.oxylabs.io:7777`) for outgoing OkHttp requests,
      switched on per target under `app.proxy.*` and off for every target by default:
      `windguru` (forecasts and model discovery), `live-stations` (the 14 station strategies)
      and `other` (Google Maps, ICM meteo.pl, the `/api/v1/status/sources` pings)
    - Credentials only from the environment: `OXYLABS_USERNAME`, `OXYLABS_PASSWORD`, plus
      the optional exit country `OXYLABS_COUNTRY`. The `customer-` prefix and `-cc-<country>`
      suffix Oxylabs expects in the username are added by `OxylabsProxy.proxyUsername()`.
      Without a country the exit IPs come from the whole worldwide pool; with one, all of
      them come from that country (Oxylabs takes one country per username, not a list)
    - The exit IP rotates per connection, not per request: a pooled connection lives up to
      5 minutes and every request sent over it leaves from the same IP
    - The Windguru client stays on HTTP/1.1: HTTP/2 would multiplex a whole sweep over one
      connection and so one exit IP. A sweep once failed on every spot with `HTTP 302`;
      the cause was not confirmed, and the redirect target is logged since then
    - Three `OkHttpClient` beans derived from one: the `@Primary` one is the `other` target,
      and `windguruHttpClient` / `liveStationsHttpClient` (`OkHttpClientConfig.WINDGURU_HTTP_CLIENT`,
      `LIVE_STATIONS_HTTP_CLIENT`) are injected with `@Qualifier`. They share one dispatcher
      and connection pool, so the per-host cap on Windguru holds across all of them. A new
      live station strategy must take the `LIVE_STATIONS_HTTP_CLIENT` qualifier, or it goes
      through the `other` switch
    - A target switched on without credentials goes direct and logs a warning, rather than
      failing the startup. A 407 to a request already carrying the credential is not retried
    - OpenAI is never proxied: Spring AI reaches it through its own HTTP client
    - The Windguru source ping on `/api/v1/status/sources` uses the Windguru client, so it
      reports what the forecasts see
    - `/api/v1/metrics` carries a `proxy` block (per target `enabled`/`proxied`, endpoint,
      country, never the credentials) and the connection counts from
      `varun.http.client.connections.opened{route=proxy|direct}`, shown on `/metrics` in
      the "Outgoing Proxy" card
    - The switches are read from the environment (`OXYLABS_WINDGURU_ENABLED`,
      `OXYLABS_LIVE_STATIONS_ENABLED`, `OXYLABS_OTHER_ENABLED`), set in `.env` next to the
      credentials and passed into the containers by both docker compose files, so local and
      prod can differ without editing `application.yml`. A `--app.proxy.<target>.enabled=true`
      argument still works and wins over the environment

## Adding New Kite Spots

**Automated Method (Recommended)**:
Use the specialized `kite-spot-creator` agent available in `.claude/agents/kite-spot-creator.md`. This agent automates the entire process of researching, validating, and generating properly formatted spot entries with both English and Polish translations.

To trigger the agent, users can simply request:
- "Add [location name] as a new kite spot"
- "I want to add [spot name] to the spots list"

The agent handles all research, validation, and JSON generation automatically.

**Manual Method**:
When adding a new kite spot manually, follow this process:

1. Research the spot (Windguru URL, coordinates, conditions)
2. Generate valid JSON following the schema from existing spots in `src/main/resources/spots.json`
3. Validate all URLs are real and accessible
4. Write the description in every language in `src/main/resources/spot-info/<code>.json`, English (`en.json`) and Polish (`pl.json`) included
5. Add the new spot to `src/main/resources/spots.json`
6. Test the application to ensure it loads correctly

**Important**:
- All fields must be filled (use "" for optional URLs if unavailable)
- Windguru URLs must be real (search windguru.cz for actual station IDs)
- Location URLs should point to the exact launch area
- Water temperature and best wind directions must be accurate
- Always provide the description in all 18 languages in
  `src/main/resources/spot-info/<code>.json` under the spot's `wgId` (`SpotInfoTranslationsTest`
  fails when a spot or a field is missing, or when a removed spot is still there)

## Android App

- Location: `android/` - a separate Gradle build (Kotlin 2.4, AGP 9, Compose, Navigation 3, Hilt,
  Room, MapLibre, WorkManager, Glance). Spec: `android/SPEC.md`; developer notes and module map:
  `android/README.md`
- Consumes the public API only (`/api/v1/session`, `/spots`, `/spots/{id}[/{model}]`, `/spots/{id}/info`,
  `/forecast/{id}`, `/wind`, `/status`, `/status/forecast`, `/sponsors`, and the paid AI analysis POST behind a confirmation).
  Sends `X-Client: varun-android/<version>`. Changing these response shapes affects the app: its
  DTOs tolerate missing/extra fields, but renamed fields silently become absent
- Web domain rules are ported to `android/core/domain` and must stay in sync with
  `src/frontend/js/common/{weather,date,calculator,map}.js` (wind classes, 60 min staleness,
  windy days, calculator - golden-tested against calculator.js, wind field maths)
- Commands (from `android/`): `./gradlew test lintDebug assembleRelease`
- CI: `.github/workflows/android.yml` (runs on `android/**` changes; `android-v*` tags upload a
  signed AAB to the Play production track). The backend `ci.yml` ignores `android/**`
- App Links are verified through `/.well-known/assetlinks.json` (source `src/frontend/assets/assetlinks.json`, copied by `build.ts`; fingerprints from Play Console → Grow users → Deep links)
- Speaks the website's languages: `AppLanguage` (`android/core/model`) follows `src/frontend/js/common/languages.js`,
  held together by `LanguagesTest`. Follows the phone's language (English when unsupported) unless one is picked in the settings

## Command-Line Client (CLI)

- Location: `cli/` - a Rust crate (edition 2024, toolchain pinned in `cli/rust-toolchain.toml`),
  package `varun-cli`, binary `varun`. Spec: `cli/SPEC.md`; usage and developer notes: `cli/README.md`
- Gives a terminal the MCP server's answers: `spots`, `spot`, `search`, `countries`, `country`,
  `wind`, `windy`, `status` mirror the MCP tools (same defaults, limits and not-found wording), plus
  `now`, `fav`, `open`, `config`, `completions` and `--watch`. Never calls the paid AI analysis
- Consumes the public API only (`/api/v1/session`, `/spots`, `/spots/{id}[/{model}]`, `/forecast/{id}`,
  `/wind?hours=N`, `/status`, `/status/forecast`, `/api/v1/health`, `/llms/*.md`). Sends
  `X-Client: varun-cli/<version>`. Its DTOs tolerate missing/extra fields, but renamed fields
  silently become absent
- `--format md` prints the `/llms` documents verbatim; the other formats compute client-side with a
  Rust port of `LlmController` (`cli/src/domain/`, `cli/src/render/md.rs`). `cli/tests/parity.rs`
  holds that port to the server's output byte for byte, over fixtures captured by
  `cli/tests/fixtures/capture.sh` - a change to `LlmController`'s renderers or constants needs the
  fixtures recaptured and the CLI changed with it
- Wind classes and the 60 min staleness rule must stay in sync with `src/frontend/js/common/{weather,date}.js`
- Commands (from `cli/`): `cargo test`, `cargo clippy --all-targets -- -D warnings`, `cargo fmt`,
  `cargo llvm-cov`, `cargo deny check`
- CI: `.github/workflows/cli.yml` (runs on `cli/**` changes; `cli-v*` tags publish a GitHub Release
  with Linux x86_64/arm64 musl and macOS arm64 archives, not marked latest). The backend `ci.yml`
  ignores `cli/**`
- Installed with `curl -fsSL https://varun.surf/cli/install.sh | sh`. The script's source is
  `src/frontend/assets/cli/install.sh` (copied by `build.ts`, so it ships with a backend deploy,
  not with a CLI release); `WebConfig` serves it as `text/plain`, `CacheControlFilter` revalidates
  `/cli/`, and `SessionAuthenticationFilter` treats `.sh` as a static asset (no cookie)

## Related Documentation

For comprehensive project documentation, refer to these additional files:

- **README.md**: User-facing project description, feature list, build instructions, deployment guide, and CI/CD setup
- **docs/BACKEND.md**: Detailed backend architecture with ASCII diagrams, system flow visualization, data model specifications, caching strategy, concurrency patterns, and API endpoint reference
- **docs/ARTICLES.md**: How to add an article, its block types and what they show
- **docs/FRONTEND.md**: Complete frontend architecture documentation including component structure, routing strategy, state management, styling patterns, i18n implementation, performance optimizations, and build process
- **AGENTS.md**: AI coding assistant context with detailed technical specifications, development guidelines, and implementation notes (alternative to this file for different AI tools)

**When to reference each document:**
- **README.md** - For project overview, getting started, building, running, and deploying
- **docs/BACKEND.md** - For understanding backend system architecture, data flow, service interactions, and concurrency model
- **docs/FRONTEND.md** - For frontend development, UI components, JavaScript architecture, styling, and client-side features
- **AGENTS.md** - For AI assistants needing structured context about the entire stack

## Contact & Contributing

This is a personal project by @pwittchen. For issues or feature requests, use GitHub Issues.
